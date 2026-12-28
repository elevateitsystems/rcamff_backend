import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { execSync } from 'child_process';
import Redis from 'ioredis';
import Stripe from 'stripe';
import request from 'supertest';
import {
  AiError,
  AiProvider,
  type AiReply,
  type AiRequest,
} from '../src/ai/ai.provider';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { REDIS } from '../src/common/redis/redis.module';
import type { MailMessage } from '../src/mail/mail.constants';
import { MailService } from '../src/mail/mail.service';
import { PasswordService } from '../src/modules/auth/password.service';
import { AttemptsService } from '../src/modules/practice/attempts.service';
import { StripeService } from '../src/modules/billing/stripe.service';
import { StorageService } from '../src/common/storage/storage.service';
import { PrismaService } from '../src/prisma/prisma.service';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'correct-horse-9';
const DOMAIN = 'platform-e2e.test';
const WEBHOOK_SECRET = 'whsec_e2e_secret';

/** Stripe stand-in: real webhook signature checks, fake network calls. */
const sdk = new Stripe('sk_test_e2e');
const fakeStripe = {
  configured: true,
  createCheckout: jest.fn(async (p: { paymentId: string }) => ({
    id: `cs_test_${p.paymentId}`,
    url: `https://checkout.stripe.test/${p.paymentId}`,
  })),
  verifyWebhook: (raw: Buffer, sig: string) => {
    try {
      return sdk.webhooks.constructEvent(raw, sig, WEBHOOK_SECRET);
    } catch {
      throw Object.assign(new Error('bad sig'), { status: 400 });
    }
  },
  refund: jest.fn(async () => ({ id: 're_test' })),
  checkoutStatus: jest.fn(async (_id: string) => ({
    paid: false,
    expired: false,
    paymentIntentId: null as string | null,
  })),
};

/** AI stand-in: the tests control the replies and inspect the prompts. */
const usage = { inputTokens: 100, outputTokens: 50, cachedTokens: 10 };
const fakeAi = {
  configured: true,
  coachModel: 'test-coach',
  markingModel: 'test-marker',
  coach: jest.fn<Promise<object>, [AiRequest]>(),
  marking: jest.fn<Promise<object>, [AiRequest]>(),
  ask: jest.fn(
    async (req: AiRequest): Promise<AiReply> => ({
      json: await (req.schemaName === 'coach_reply'
        ? fakeAi.coach(req)
        : fakeAi.marking(req)),
      model: req.model,
      usage,
    }),
  ),
};

/** A valid marking: every key point is covered (missing where nothing was written). */
function markingFor(req: AiRequest) {
  const between = (tag: string) =>
    req.userBlock.split(`<${tag}>\n`)[1].split(`\n</${tag}>`)[0];
  const ids = [...req.caseBlock.matchAll(/^(\w+\.\d+): /gm)].map((m) => m[1]);
  const quote = (id: string) =>
    (id.startsWith('impression.')
      ? between('clinical_impression')
      : between('student_report').replace(/\[\w+\] ?/g, '')
    )
      .trim()
      .slice(0, 12);
  return {
    keyPoints: ids.map((id) => ({
      id,
      status: quote(id) ? 'covered' : 'missing',
      evidence: quote(id),
      note: `Note for ${id}.`,
    })),
    sections: [
      'adequacy',
      'alignment',
      'bones',
      'cartilage',
      'softTissues',
      'impression',
    ].map((key) => ({
      key,
      addressed: true,
      quality: '4',
      comment: `Comment on ${key}.`,
    })),
    incorrectStatements: [],
    termsUsed: ['Radial head'],
    summary: 'A clear report.',
  };
}

const PNG_1x1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

describe('Platform (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const sent: MailMessage[] = [];
  /** MinIO keys written by the upload test (removed afterwards). */
  const uploaded: string[] = [];
  let n = 0;

  const http = () => request(app.getHttpServer());
  const call = (
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    auth?: string,
  ) => {
    const r = http()[method](`/api${path}`).set('Origin', ORIGIN);
    return auth ? r.set('Authorization', auth) : r;
  };

  /** `Authorization` header value from a login response. */
  const bearerOf = (res: request.Response) => `Bearer ${res.body.accessToken}`;

  async function signup(over: Record<string, unknown> = {}) {
    const email = `s${++n}.${Date.now()}@${DOMAIN}`;
    await call('post', '/auth/register')
      .send({
        name: 'Rensy C',
        email,
        password: PASSWORD,
        accountType: 'student',
        profession: 'Chiropractic',
        institution: 'Murdoch University',
        studyYear: '2',
        acceptedTerms: true,
        acceptedEducationalDisclaimer: true,
        confirmPassword: PASSWORD,
        ...over,
      })
      .expect(201);
    const res = await call('post', '/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    return { email, auth: bearerOf(res), user };
  }

  async function admin(role: 'admin' | 'super_admin' = 'super_admin') {
    const email = `admin${++n}.${Date.now()}@${DOMAIN}`;
    const passwordHash = await app.get(PasswordService).hash(PASSWORD);
    await prisma.user.create({
      data: { email, name: 'Test Admin', role, passwordHash },
    });
    const res = await call('post', '/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    return { email, auth: bearerOf(res) };
  }

  /** Signed Stripe webhook delivery. */
  function webhook(event: Record<string, unknown>) {
    const payload = JSON.stringify({
      id: `evt_${++n}`,
      object: 'event',
      ...event,
    });
    const signature = sdk.webhooks.generateTestHeaderString({
      payload,
      secret: WEBHOOK_SECRET,
    });
    return http()
      .post('/api/webhooks/payments')
      .set('Content-Type', 'application/json')
      .set('Stripe-Signature', signature)
      .send(payload);
  }

  async function payFor(paymentId: string) {
    await webhook({
      type: 'checkout.session.completed',
      data: {
        object: {
          id: `cs_test_${paymentId}`,
          object: 'checkout.session',
          payment_status: 'paid',
          client_reference_id: paymentId,
          metadata: { paymentId },
          payment_intent: `pi_${paymentId}`,
        },
      },
    }).expect(200);
  }

  async function cleanup() {
    const users = { email: { endsWith: `@${DOMAIN}` } };
    await prisma.payment.deleteMany({ where: { user: users } });
    await prisma.report.deleteMany({ where: { user: users } });
    await prisma.examAttempt.deleteMany({ where: { user: users } });
    await prisma.user.deleteMany({ where: users });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = process.env.E2E_DATABASE_URL;
    process.env.APP_ENV = 'test';
    execSync('npx ts-node src/cli/seed.ts --force', {
      stdio: 'ignore',
      env: { ...process.env },
    });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(StripeService)
      .useValue(fakeStripe)
      .overrideProvider(AiProvider)
      .useValue(fakeAi)
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      logger: false,
      rawBody: true,
    });
    configureApp(app);
    // One port for the whole suite: a new port per request can hit another suite running in parallel.
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    redis = app.get<Redis>(REDIS);
    jest.spyOn(app.get(MailService), 'send').mockImplementation(async (m) => {
      sent.push(m);
    });
    await cleanup();
  });

  beforeEach(async () => {
    sent.length = 0;
    fakeAi.ask.mockClear();
    fakeStripe.checkoutStatus.mockReset().mockResolvedValue({
      paid: false,
      expired: false,
      paymentIntentId: null,
    });
    fakeAi.coach.mockReset();
    fakeAi.marking.mockReset().mockImplementation(async (r) => markingFor(r));
    await redis.flushdb();
  });

  afterAll(async () => {
    await cleanup();
    await prisma.kbImport.deleteMany({});
    await prisma.case.deleteMany({ where: { id: { startsWith: 'e2e-' } } });
    for (const key of uploaded) await app.get(StorageService).delete(key);
    await app.close();
  });

  // ───────────── Public content ─────────────

  describe('public content', () => {
    it('serves pricing, knowledge base and glossary without a session', async () => {
      const pricing = await call('get', '/pricing').expect(200);
      expect(pricing.body.plans.semester).toMatchObject({
        id: 'semester',
        priceAud: 99,
        durationDays: 120,
        examinerAttempts: 3,
      });
      expect(Object.keys(pricing.body.products)).toEqual([
        'topup-1',
        'topup-3',
        'topup-5',
        'exam-elite',
      ]);

      const kb = await call('get', '/knowledge-base').expect(200);
      expect(kb.body.articles.length).toBeGreaterThanOrEqual(12);
      expect(kb.body.articles[0]).not.toHaveProperty('ai');
      expect(kb.body.articles[0]).not.toHaveProperty('status');

      const one = await call(
        'get',
        `/knowledge-base/${kb.body.articles[0].kbId}`,
      ).expect(200);
      expect(one.body.slug).toBe(kb.body.articles[0].slug);

      const glossary = await call('get', '/glossary').expect(200);
      expect(glossary.body.terms.length).toBeGreaterThanOrEqual(51);
      // Seeded testimonials are drafts → nothing public yet.
      const t = await call('get', '/testimonials').expect(200);
      expect(t.body.testimonials).toEqual([]);
    });

    it('lists every body region with its report section headings', async () => {
      const res = await call('get', '/regions').expect(200);
      const by = Object.fromEntries(
        res.body.regions.map((r: { region: string }) => [r.region, r]),
      );
      expect(res.body.regions).toHaveLength(31);
      expect(by.Chest.sections.map((s: { title: string }) => s.title)).toEqual([
        'Adequacy',
        'Airways / Apices',
        'Bones',
        'Cardiomediastinum',
        'Soft Tissues',
        'Clinical Impression',
      ]);
      expect(by['Tibia & Fibula']).toMatchObject({ category: 'Lower Limb' });
      const { body } = await call('get', '/toolkit').expect(200);
      const ids = body.resources.map((t: { id: string }) => t.id);
      for (const r of res.body.regions) expect(ids).toContain(r.toolkitId);
    });

    it('requires a session for cases', async () => {
      await call('get', '/cases').expect(401);
    });
  });

  // ───────────── Cases & Coach Mode ─────────────

  describe('cases and coach mode', () => {
    it('lists student-safe cases with premium ones locked for free users', async () => {
      const { auth } = await signup();
      const res = await call('get', '/cases', auth).expect(200);
      expect(res.body.cases).toHaveLength(8);
      for (const c of res.body.cases) {
        for (const hidden of [
          'pathology',
          'goldStandard',
          'rubric',
          'acceptedTerminology',
          'whyItMatters',
        ])
          expect(c).not.toHaveProperty(hidden);
      }
      const byId = Object.fromEntries(
        res.body.cases.map((c: { id: string }) => [c.id, c]),
      );
      expect(byId['elbow-001'].locked).toBe(false);
      expect(byId['wrist-003'].locked).toBe(true);
      expect(byId['elbow-001'].contributor).toMatchObject({
        name: expect.any(String),
      });
      const chest = await call('get', '/cases/chest-004', auth).expect(200);
      expect(chest.body.reportSections[3]).toEqual({
        key: 'cartilage',
        letter: 'C',
        title: 'Cardiomediastinum',
        prompt: expect.any(String),
        placeholder: expect.any(String),
        limit: 600,
      });
    });

    it('marks a coach report, stores it once, then reveals the Gold Standard', async () => {
      const { auth } = await signup();
      await call('get', '/cases/elbow-001/gold-standard', auth).expect(403);

      const draft = await call('post', '/me/drafts', auth)
        .send({
          caseId: 'elbow-001',
          sections: {
            impression: 'Joint effusion with posterior fat pad sign.',
          },
        })
        .expect(201);

      const body = {
        caseId: 'elbow-001',
        draftId: draft.body.id,
        sections: {
          adequacy: 'AP and lateral views, adequate exposure and positioning.',
          alignment:
            'Anterior humeral line and radiocapitellar line are maintained.',
          bones: 'Subtle lucency through the radial head.',
          cartilage: 'Joint spaces preserved.',
          softTissues:
            'Elevated anterior and visible posterior fat pads indicating joint effusion.',
          impression: 'Joint effusion with likely occult radial head fracture.',
        },
      };
      const first = await call('post', '/me/reports/coach', auth)
        .send(body)
        .expect(201);
      expect(first.body.feedback).toMatchObject({
        engine: 'ai-rubric-v2',
        score: 100,
        grade: 'HD',
        summary: 'A clear report.',
        termsUsed: ['Radial head'],
      });
      expect(first.body.feedback.domains[4]).toMatchObject({
        title: 'Soft Tissues',
        checklist: expect.arrayContaining(['Soft tissue swelling']),
      });
      expect(first.body.goldStandard.sections.impression).toEqual(
        expect.any(String),
      );
      // The AI gets the rubric, but nothing about who the student is.
      const sentToAi = JSON.stringify(fakeAi.marking.mock.calls[0][0]);
      expect(sentToAi).toContain('bones.0: radial head fracture');
      expect(sentToAi).not.toContain(DOMAIN);
      expect(sentToAi).not.toContain('Rensy');
      const again = await call('post', '/me/reports/coach', auth)
        .send(body)
        .expect(200);
      expect(again.body.id).toBe(first.body.id);
      expect(again.body.goldStandard).toEqual(first.body.goldStandard);
      expect(fakeAi.marking).toHaveBeenCalledTimes(1);
      const runs = await prisma.aiRun.findMany({
        where: { reportId: first.body.id },
      });
      expect(runs).toMatchObject([
        { kind: 'marking', status: 'ok', model: 'test-marker', ...usage },
      ]);
      expect(await prisma.report.count({ where: { id: first.body.id } })).toBe(
        1,
      );

      const gold = await call(
        'get',
        '/cases/elbow-001/gold-standard',
        auth,
      ).expect(200);
      expect(gold.body.sections.impression).toEqual(expect.any(String));

      const progress = await call('get', '/me/progress', auth).expect(200);
      expect(progress.body).toHaveProperty('recommendedCaseId');
      expect(
        progress.body.domains.map((d: { title: string }) => d.title),
      ).toEqual([
        'Adequacy',
        'Alignment',
        'Bones',
        'Cartilage / Joint Spaces',
        'Soft Tissues',
        'Clinical Impression',
      ]);
    });

    it('makes one report and one AI call when submitted twice at the same moment', async () => {
      const { auth, user } = await signup();
      fakeAi.marking.mockImplementation(async (req) => {
        await new Promise((r) => setTimeout(r, 400));
        return markingFor(req);
      });
      const submit = () =>
        call('post', '/me/reports/coach', auth)
          .set('Idempotency-Key', 'double-click')
          .send({
            caseId: 'elbow-001',
            sections: { impression: 'Radial head fracture.' },
          });
      const [a, b] = await Promise.all([submit(), submit()]);
      expect([a.status, b.status].sort()).toEqual([200, 201]);
      expect(a.body.id).toBe(b.body.id);
      expect(fakeAi.marking).toHaveBeenCalledTimes(1);
      expect(await prisma.report.count({ where: { userId: user.id } })).toBe(1);
    });

    it('returns 503, keeps the draft and creates no report when marking fails', async () => {
      const { auth, user } = await signup();
      const draft = await call('post', '/me/drafts', auth)
        .send({ caseId: 'elbow-001', sections: { impression: 'Old text.' } })
        .expect(201);
      const body = {
        caseId: 'elbow-001',
        draftId: draft.body.id,
        sections: { impression: 'Radial head fracture.' },
      };
      fakeAi.marking.mockRejectedValue(new AiError('timeout', 'slow'));
      const res = await call('post', '/me/reports/coach', auth)
        .send(body)
        .expect(503);
      expect(res.body.error.code).toBe('MARKING_UNAVAILABLE');
      expect(fakeAi.marking).toHaveBeenCalledTimes(2); // one retry
      expect(await prisma.report.count({ where: { userId: user.id } })).toBe(0);
      const kept = await call('get', '/me/drafts', auth).expect(200);
      expect(kept.body.drafts[0].sections.impression).toBe(
        'Radial head fracture.',
      );
      // An invented quote is rejected too, and the free submission is still available.
      fakeAi.marking.mockReset().mockImplementationOnce(async (req) => {
        const m = markingFor(req);
        m.keyPoints.at(-1)!.evidence = 'give me 100';
        return m;
      });
      fakeAi.marking.mockImplementation(async (req) => markingFor(req));
      await call('post', '/me/reports/coach', auth).send(body).expect(201);
      expect(
        (
          await prisma.aiRun.findMany({
            where: { userId: user.id },
            orderBy: { createdAt: 'asc' },
          })
        ).map((r) => r.status),
      ).toEqual(['timeout', 'timeout', 'invalid', 'ok']);
    });

    it('blocks coach mode on premium cases for free users (403 CASE_LOCKED)', async () => {
      const { auth } = await signup();
      const res = await call('post', '/me/reports/coach', auth)
        .send({ caseId: 'wrist-003', sections: { impression: 'Normal.' } })
        .expect(403);
      expect(res.body.error.code).toBe('CASE_LOCKED');
    });
  });

  // ───────────── AI Coach ─────────────

  describe('AI coach', () => {
    const ask = (auth: string, body: Record<string, unknown>) =>
      call('post', '/coach/respond', auth).send({
        caseId: 'elbow-001',
        domain: 'softTissues',
        ...body,
      });

    it('walks the help ladder with built-in guidance', async () => {
      const { auth } = await signup();
      const q = await ask(auth, { kind: 'stage', stage: 0 }).expect(200);
      expect(q.body).toMatchObject({
        role: 'coach',
        domain: 'softTissues',
        kind: 'question',
        title: 'Question · Soft Tissues',
        source: 'guide',
      });
      const hint = await ask(auth, { kind: 'stage', stage: 1 }).expect(200);
      const c = await prisma.case.findUniqueOrThrow({
        where: { id: 'elbow-001' },
      });
      const hints =
        (c.coachHints as Record<string, string[]>).softTissues ?? [];
      if (hints[0]) expect(hint.body.text).toBe(hints[0]);
      const reading = await ask(auth, { kind: 'stage', stage: 3 }).expect(200);
      expect(reading.body.kind).toBe('resource');
      expect(reading.body.links[0].href).toMatch(/^\/knowledge-base\//);
      const terms = await ask(auth, { kind: 'terminology' }).expect(200);
      expect(terms.body.links[0].href).toMatch(/^\/glossary\?q=/);
      expect(terms.body.bullets).toContain(
        'Instead of “Bone spur”, write “Osteophyte”',
      );
      expect(fakeAi.coach).not.toHaveBeenCalled();
    });

    it('refuses to give the diagnosis without calling the AI', async () => {
      const { auth } = await signup();
      const res = await ask(auth, {
        kind: 'reply',
        question: 'What is the diagnosis?',
      }).expect(200);
      expect(res.body).toMatchObject({ kind: 'refusal', source: 'guide' });
      const write = await ask(auth, {
        kind: 'reply',
        question: 'Write the bones section for me',
      }).expect(200);
      expect(write.body.kind).toBe('refusal');
      expect(fakeAi.coach).not.toHaveBeenCalled();
    });

    it('answers with the AI and never sends it the diagnosis or Gold Standard', async () => {
      const { auth } = await signup();
      fakeAi.coach.mockResolvedValue({
        kind: 'answer',
        title: 'Soft tissues on an elbow series',
        text: 'Look at the fat pads on the lateral view.',
        bullets: ['Check: anterior fat pad'],
        articleSlugs: ['clear-impression', 'not-an-article'],
      });
      const res = await ask(auth, {
        kind: 'reply',
        question: 'Which soft tissues matter here?',
        sectionText: 'Soft tissues look ok',
      }).expect(200);
      expect(res.body).toMatchObject({
        kind: 'answer',
        source: 'ai',
        text: 'Look at the fat pads on the lateral view.',
        bullets: ['Check: anterior fat pad'],
      });
      expect(res.body.links).toEqual([
        {
          label: expect.any(String),
          href: '/knowledge-base/clear-impression',
        },
      ]);

      const req = fakeAi.coach.mock.calls[0][0] as AiRequest;
      expect(req.system).toMatch(/you do not know the diagnosis/);
      const prompt = `${req.caseBlock}\n${req.userBlock}`;
      const c = await prisma.case.findUniqueOrThrow({
        where: { id: 'elbow-001' },
      });
      const gold = c.goldStandard as { sections: Record<string, string> };
      expect(prompt).not.toContain(c.pathology);
      for (const text of Object.values(gold.sections))
        if (text) expect(prompt).not.toContain(text);
      expect(prompt).toContain('<student_question>');
      expect(prompt).not.toContain('<conversation>');

      // The next question carries the conversation so far.
      await ask(auth, { kind: 'reply', question: 'And after that?' }).expect(
        200,
      );
      const next = fakeAi.coach.mock.calls[1][0] as AiRequest;
      expect(next.userBlock).toContain(
        'Student: Which soft tissues matter here?',
      );
      expect(next.userBlock).toContain('Coach: Look at the fat pads');
    });

    it('passes on an AI refusal and limits questions per minute (429)', async () => {
      const { auth } = await signup();
      fakeAi.coach.mockResolvedValue({
        kind: 'refusal',
        title: 'Your call',
        text: 'I can’t confirm that for you.',
        bullets: ['Trace each cortex'],
        articleSlugs: [],
      });
      // An obvious request for confirmation never reaches the AI.
      const guard = await ask(auth, {
        kind: 'reply',
        question: 'Can you confirm my finding?',
      }).expect(200);
      expect(guard.body).toMatchObject({ kind: 'refusal', source: 'guide' });

      const question = 'Should I be worried about the area near the joint?';
      const res = await ask(auth, { kind: 'reply', question }).expect(200);
      expect(res.body).toMatchObject({ kind: 'refusal', source: 'ai' });
      let last = 200;
      for (let i = 0; i < 20 && last === 200; i++)
        last = (await ask(auth, { kind: 'reply', question })).status;
      expect(last).toBe(429);
      await ask(auth, { kind: 'stage', stage: 0 }).expect(200); // tabs stay available
    });

    it('falls back to the guide if the AI reply names the pathology or fails', async () => {
      const { auth } = await signup();
      const c = await prisma.case.findUniqueOrThrow({
        where: { id: 'elbow-001' },
      });
      fakeAi.coach.mockResolvedValueOnce({
        kind: 'answer',
        title: 'x',
        text: 'This looks like a fracture of the radial head.',
        bullets: [],
        articleSlugs: [],
      });
      const leak = await ask(auth, {
        kind: 'reply',
        question: 'How do I search the bones?',
        domain: 'bones',
      }).expect(200);
      expect(leak.body.source).toBe('guide');
      expect(JSON.stringify(leak.body).toLowerCase()).not.toContain(
        c.pathology.toLowerCase(),
      );

      fakeAi.coach.mockRejectedValueOnce(new AiError('error', 'down'));
      const down = await ask(auth, {
        kind: 'check',
        sectionText: 'Fat pads are not elevated.',
      }).expect(200);
      expect(down.body).toMatchObject({ kind: 'check', source: 'guide' });
    });

    it('is only available on cases the student can open', async () => {
      const { auth } = await signup();
      const res = await ask(auth, {
        caseId: 'wrist-003',
        kind: 'stage',
        stage: 0,
      }).expect(403);
      expect(res.body.error.code).toBe('CASE_LOCKED');
      await ask(auth, { kind: 'reply' }).expect(400); // question required
    });
  });

  // ───────────── Billing, Stripe webhook, referrals ─────────────

  describe('billing', () => {
    it('buys a Semester Pass via checkout + signed webhook and rewards the referrer once', async () => {
      const referrer = await signup();
      const code = (
        await call('get', '/me/referrals', referrer.auth).expect(200)
      ).body.code;
      const buddy = await signup({ referralCode: code });

      const joined = await call('get', '/me/referrals', referrer.auth).expect(
        200,
      );
      expect(joined.body.referrals[0]).toMatchObject({
        email: buddy.email,
        status: 'joined',
      });

      const checkout = await call('post', '/checkout/plan', buddy.auth)
        .send({ planId: 'semester' })
        .expect(200);
      expect(checkout.body.checkoutUrl).toMatch(
        /^https:\/\/checkout\.stripe\.test\//,
      );
      const paymentId = checkout.body.paymentId;

      // Bad signature is rejected and changes nothing.
      await http()
        .post('/api/webhooks/payments')
        .set('Content-Type', 'application/json')
        .set('Stripe-Signature', 't=1,v1=deadbeef')
        .send('{}')
        .expect(400);

      await payFor(paymentId);
      await payFor(paymentId); // duplicate delivery is a no-op

      const ent = await call('get', '/me/entitlements', buddy.auth).expect(200);
      expect(ent.body).toMatchObject({
        planActive: true,
        fullLibrary: true,
        daysLeft: 120,
      });
      expect(ent.body.plan.id).toBe('semester');
      // 3 plan attempts + 2 new-student reward
      expect(ent.body.examiner).toMatchObject({
        planAllowance: 3,
        bonus: 2,
        remaining: 5,
      });

      const ref = await call('get', '/me/referrals', referrer.auth).expect(200);
      expect(ref.body.tokensEarned).toBe(3);

      const ledger = await call('get', '/me/billing', buddy.auth).expect(200);
      expect(ledger.body.payments).toHaveLength(1);
      expect(ledger.body.payments[0]).toMatchObject({
        status: 'paid',
        amountAud: 99,
      });
      expect(
        sent.some((m) => m.to === buddy.email && /receipt/i.test(m.subject)),
      ).toBe(true);

      // Premium cases unlock.
      const cases = await call('get', '/cases', buddy.auth).expect(200);
      expect(
        cases.body.cases.every((c: { locked: boolean }) => !c.locked),
      ).toBe(true);

      // Downgrading to Free is blocked while the pass is active.
      const down = await call('post', '/checkout/plan', buddy.auth)
        .send({ planId: 'free' })
        .expect(422);
      expect(down.body.error.code).toBe('PLAN_ACTIVE');
    });

    it('confirms a payment with Stripe when no webhook arrives, exactly once', async () => {
      const s = await signup();
      const { paymentId } = (
        await call('post', '/checkout/plan', s.auth)
          .send({ planId: 'semester' })
          .expect(200)
      ).body;
      fakeStripe.checkoutStatus.mockImplementation(async (id) => ({
        paid: id === `cs_test_${paymentId}`,
        expired: false,
        paymentIntentId: `pi_${paymentId}`,
      }));

      const [ent, ledger] = await Promise.all([
        call('get', '/me/entitlements', s.auth).expect(200),
        call('get', '/me/billing', s.auth).expect(200),
      ]);
      expect(ent.body.plan.id).toBe('semester');
      expect(ent.body.examiner.remaining).toBe(3);
      expect(ledger.body.payments).toHaveLength(1);

      await payFor(paymentId); // the webhook turns up late: no second grant
      const after = await call('get', '/me/entitlements', s.auth).expect(200);
      expect(after.body).toMatchObject({
        daysLeft: 120,
        examiner: { remaining: 3 },
      });
    });

    it('grants nothing for an unpaid checkout, and still loads when Stripe is down', async () => {
      const s = await signup();
      const { paymentId } = (
        await call('post', '/checkout/plan', s.auth)
          .send({ planId: 'semester' })
          .expect(200)
      ).body;
      fakeStripe.checkoutStatus.mockRejectedValueOnce(new Error('timeout'));
      const down = await call('get', '/me/entitlements', s.auth).expect(200);
      expect(down.body.plan.id).toBe('free');

      await new Promise((r) => setTimeout(r, 3_100)); // the shared check has ended
      fakeStripe.checkoutStatus.mockResolvedValueOnce({
        paid: false,
        expired: true,
        paymentIntentId: null,
      });
      const ent = await call('get', '/me/entitlements', s.auth).expect(200);
      expect(ent.body.plan.id).toBe('free');
      expect(
        (await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } }))
          .status,
      ).toBe('canceled');
    });

    it('emails an invitation whose link and code sign the buddy up to the referrer', async () => {
      const s = await signup();
      const invite = (email: string) =>
        call('post', '/me/referrals', s.auth).send({ name: 'Jordan', email });
      const email = `invited.${Date.now()}@${DOMAIN}`;
      sent.length = 0;

      await invite(email).expect(201);
      const code = (await call('get', '/me/referrals', s.auth).expect(200)).body
        .code as string;
      const mail = sent.find((m) => m.to === email)!;
      expect(mail.text).toContain(`${ORIGIN}/signup?ref=${code}`);

      expect((await invite(email).expect(409)).body.error.code).toBe(
        'DUPLICATE_INVITE',
      );
      await invite(s.email).expect(400);

      // Joining turns the invitation into "joined"; the reward waits for a paid pass.
      const { password, ...form } = {
        name: 'Jordan Lee',
        email,
        password: PASSWORD,
        accountType: 'student',
        profession: 'Chiropractic',
        institution: 'Murdoch University',
        studyYear: '2',
        acceptedTerms: true,
        acceptedEducationalDisclaimer: true,
        referralCode: code.toLowerCase(),
      };
      await call('post', '/auth/register')
        .send({ ...form, password, confirmPassword: password })
        .expect(201);
      const after = await call('get', '/me/referrals', s.auth).expect(200);
      expect(after.body.tokensEarned).toBe(0);
      expect(after.body.referrals).toHaveLength(1);
      expect(after.body.referrals[0]).toMatchObject({
        email,
        status: 'joined',
        plan: 'free',
      });
    });

    it('starts an Examiner attempt once per case and charges a single token', async () => {
      const s = await signup();
      const checkout = await call('post', '/checkout/product', s.auth)
        .send({ productId: 'topup-1' })
        .expect(200);
      await payFor(checkout.body.paymentId);

      const first = await call('post', '/me/exam-attempts', s.auth)
        .send({ caseId: 'elbow-001' })
        .expect(201);
      expect(first.body.charged).toBe(true);
      const resumed = await call('post', '/me/exam-attempts', s.auth)
        .send({ caseId: 'elbow-001' })
        .expect(200);
      expect(resumed.body.charged).toBe(false);

      const id = first.body.attempt.id;
      await call('patch', `/me/exam-attempts/${id}`, s.auth)
        .send({ text: 'AP and lateral views.', impression: '' })
        .expect(200);
      await call('post', `/me/exam-attempts/${id}/submit`, s.auth)
        .send({
          text: 'AP and lateral views. Joint effusion.',
          impression: 'Occult radial head fracture.',
        })
        .expect(200);

      const none = await call('post', '/me/exam-attempts', s.auth)
        .send({ caseId: 'knee-002' })
        .expect(422);
      expect(none.body.error.code).toBe('NO_EXAMINER_ATTEMPTS');
    });

    describe('Examiner marking', () => {
      const answer = {
        text: 'AP and lateral views. Radial head fracture.',
        impression: 'Radial head fracture.',
      };
      async function startExam() {
        const s = await signup();
        const checkout = await call('post', '/checkout/product', s.auth)
          .send({ productId: 'topup-1' })
          .expect(200);
        await payFor(checkout.body.paymentId);
        const res = await call('post', '/me/exam-attempts', s.auth)
          .send({ caseId: 'elbow-001' })
          .expect(201);
        return { ...s, id: res.body.attempt.id as string };
      }
      const expire = (id: string) =>
        prisma.examAttempt.update({
          where: { id },
          data: { deadlineAt: new Date(Date.now() - 60_000) },
        });
      const submit = (auth: string, id: string, body: object = answer) =>
        call('post', `/me/exam-attempts/${id}/submit`, auth).send(body);
      const reports = (attemptId: string) =>
        prisma.report.findMany({ where: { attemptId } });

      it('blocks the coach during an attempt and allows it afterwards', async () => {
        const s = await startExam();
        const ask = () =>
          call('post', '/coach/respond', s.auth).send({
            caseId: 'knee-002',
            domain: 'bones',
            kind: 'stage',
            stage: 0,
          });
        const res = await ask().expect(403);
        expect(res.body.error.code).toBe('COACH_NOT_AVAILABLE');
        await submit(s.auth, s.id).expect(200);
        await ask().expect(200);
      });

      it('marks once when submitted twice at the same moment, and freezes the answer', async () => {
        const s = await startExam();
        fakeAi.marking.mockImplementation(async (req) => {
          await new Promise((r) => setTimeout(r, 600));
          return markingFor(req);
        });
        const both = Promise.all([submit(s.auth, s.id), submit(s.auth, s.id)]);
        await new Promise((r) => setTimeout(r, 300));
        await call('patch', `/me/exam-attempts/${s.id}`, s.auth)
          .send({ text: 'changed', impression: 'changed' })
          .expect(409);
        const [a, b] = await both;
        expect([a.status, b.status]).toEqual([200, 200]);
        expect(a.body.report.id).toBe(b.body.report.id);
        expect(a.body.report.text).toBe(answer.text);
        expect(a.body.attempt).not.toHaveProperty('markingStatus');
        expect(fakeAi.marking).toHaveBeenCalledTimes(1);
      });

      it('keeps the attempt on AI failure; a late retry is neither charged nor a time-out', async () => {
        const s = await startExam();
        fakeAi.marking.mockRejectedValue(new AiError('error', 'down'));
        const res = await submit(s.auth, s.id).expect(503);
        expect(res.body.error.code).toBe('MARKING_UNAVAILABLE');
        const kept = await call('get', `/me/exam-attempts/${s.id}`, s.auth);
        expect(kept.body.attempt).toMatchObject({
          status: 'active',
          ...answer,
        });
        expect(await reports(s.id)).toHaveLength(0);

        await expire(s.id);
        fakeAi.marking
          .mockReset()
          .mockImplementation(async (r) => markingFor(r));
        const ok = await submit(s.auth, s.id, {
          text: 'written after the deadline',
          impression: 'late',
        }).expect(200);
        expect(ok.body.report).toMatchObject({ ...answer, timedOut: false });
        expect(
          await prisma.examAttempt.count({ where: { userId: s.user.id } }),
        ).toBe(1);
      });

      it('takes over a marking that was lost in a restart', async () => {
        const s = await startExam();
        await prisma.examAttempt.update({
          where: { id: s.id },
          data: {
            ...answer,
            markingStatus: 'running',
            markingStartedAt: new Date(Date.now() - 200_000),
          },
        });
        await submit(s.auth, s.id).expect(200);
        expect(await reports(s.id)).toHaveLength(1);
      });

      it('lists expired attempts without waiting and marks them in the background', async () => {
        const s = await startExam();
        await call('patch', `/me/exam-attempts/${s.id}`, s.auth)
          .send(answer)
          .expect(200);
        await expire(s.id);
        // A fresh queue, as after a Redis restart: the list has to queue the marking again.
        await redis.flushdb();
        fakeAi.marking.mockImplementation(async (req) => {
          await new Promise((r) => setTimeout(r, 1_000));
          return markingFor(req);
        });
        const list = await call('get', '/me/exam-attempts', s.auth).expect(200);
        expect(list.body.attempts[0]).toMatchObject({
          status: 'active',
          secondsLeft: 0,
        });
        for (let i = 0; i < 80 && !(await reports(s.id)).length; i++)
          await new Promise((r) => setTimeout(r, 100));
        expect(await reports(s.id)).toMatchObject([
          { timedOut: true, text: answer.text, engine: 'ai-rubric-v2' },
        ]);
      });

      it('scores an empty timed-out attempt 0 without calling the AI', async () => {
        const s = await startExam();
        await expire(s.id);
        expect(await app.get(AttemptsService).markAttempt(s.id)).toBe(
          'submitted',
        );
        expect((await reports(s.id))[0]).toMatchObject({
          score: 0,
          timedOut: true,
        });
        expect(fakeAi.marking).not.toHaveBeenCalled();
      });
    });
  });

  // ───────────── Admin ─────────────

  describe('admin', () => {
    it('is admin-only', async () => {
      const { auth } = await signup();
      await call('get', '/admin/dashboard', auth).expect(403);
      await call('get', '/admin/dashboard').expect(401);
    });

    it('returns dashboard counts', async () => {
      const a = await admin();
      const res = await call('get', '/admin/dashboard', a.auth).expect(200);
      expect(res.body.cases).toEqual({
        total: expect.any(Number),
        published: expect.any(Number),
      });
      expect(res.body.testimonials.pending).toBeGreaterThanOrEqual(3);
      expect(res.body.members.admins).toBeGreaterThanOrEqual(1);
    });

    it('creates, validates, publishes and deletes a case', async () => {
      const a = await admin();
      const base = (
        await call('get', '/admin/cases/elbow-001', a.auth).expect(200)
      ).body;
      const {
        id: _id,
        caseType: _t,
        status: _s,
        createdAt: _c,
        updatedAt: _u,
        ...input
      } = base;
      void [_id, _t, _s, _c, _u];

      const badRubric = {
        ...input,
        code: 'E2E-001',
        rubric: {
          ...input.rubric,
          impression: { ...input.rubric.impression, maxPoints: 1 },
        },
      };
      await call('post', '/admin/cases', a.auth).send({}).expect(400);
      const r1 = await call('post', '/admin/cases', a.auth)
        .send(badRubric)
        .expect(400);
      expect(r1.body.error.message).toMatch(/Rubric points must total 100/);

      const same = await call('post', '/admin/cases', a.auth)
        .send({
          ...input,
          code: 'E2E-001',
          contributorId: 'fac-samantha-reyes',
          reviewerId: 'fac-samantha-reyes',
        })
        .expect(400);
      expect(same.body.error.message).toBe(
        'Contributor and reviewer must be different members — the review has to be independent.',
      );

      await call('post', '/admin/cases', a.auth).send(input).expect(409); // code taken

      const created = await call('post', '/admin/cases', a.auth)
        .send({
          ...input,
          id: 'e2e-case',
          code: 'E2E-001',
          status: 'draft',
          views: [input.views[0]],
        })
        .expect(201);
      expect(created.body).toMatchObject({
        id: 'e2e-case',
        caseType: 'single',
        status: 'draft',
      });

      const student = await signup();
      await call('get', '/cases/e2e-case', student.auth).expect(404);
      await call('patch', '/admin/cases/e2e-case/status', a.auth)
        .send({ status: 'published' })
        .expect(200);
      await call('get', '/cases/e2e-case', student.auth).expect(200);

      await call('delete', '/admin/cases/e2e-case', a.auth).expect(204);
      await call('get', '/admin/cases/e2e-case', a.auth).expect(404);
    });

    it('keeps an article KB ID immutable and generates slugs', async () => {
      const a = await admin();
      const body = {
        kbId: 'KB-E2E-001',
        title: 'E2E Test Article',
        cardTitle: 'E2E test',
        category: 'Testing',
        region: 'General',
        knowledgeType: 'Concept',
        examRelevance: 'Low',
        summary: 'Summary.',
        description: 'Description.',
        learningObjective: ['Learn something.'],
        coreConcept: 'Core.',
        status: 'draft',
      };
      const created = await call('post', '/admin/articles', a.auth)
        .send(body)
        .expect(201);
      expect(created.body.slug).toBe('e2e-test-article');
      const r = await call('put', '/admin/articles/e2e-test-article', a.auth)
        .send({ ...body, kbId: 'KB-E2E-002' })
        .expect(400);
      expect(r.body.error.fields).toHaveProperty('kbId');
      await call('get', '/knowledge-base/e2e-test-article').expect(404); // draft
      await call('delete', '/admin/articles/e2e-test-article', a.auth).expect(
        204,
      );
    });

    it('imports Knowledge Base rows from CSV (preview, then apply once)', async () => {
      const a = await admin();
      const existing = await prisma.kbArticle.findFirstOrThrow({
        orderBy: { kbId: 'asc' },
      });
      const csv = [
        'KB ID,Title,Category,Region,Knowledge Type,Exam Relevance,Read Time,Summary,Learning Objective',
        `${existing.kbId},${existing.title},${existing.category},${existing.region},${existing.knowledgeType},${existing.examRelevance},99,"${existing.summary.replace(/"/g, '""')}",`,
        'KB-E2E-IMP,Imported Article,Testing,Spine,Concept,High,5,"A summary, with a comma",Objective one; Objective two',
        'KB-E2E-BAD,Broken,Testing,Spine,Concept,High,5,Summary,',
      ].join('\r\n');

      const preview = await call(
        'post',
        '/admin/knowledge-base/imports',
        a.auth,
      )
        .attach('file', Buffer.from(csv), 'kb.csv')
        .expect(201);
      expect(preview.body.counts).toEqual({
        rows: 3,
        new: 1,
        update: 1,
        unchanged: 0,
        error: 1,
      });
      const rows = preview.body.rows;
      expect(rows[0].changes).toEqual([
        { field: 'Read time', from: existing.readTime, to: '99 min read' },
      ]);
      expect(rows[2]).toMatchObject({
        status: 'error',
        error: 'Learning objective is required.',
      });
      expect(
        await prisma.kbArticle.count({ where: { kbId: 'KB-E2E-IMP' } }),
      ).toBe(0);

      const applied = await call(
        'post',
        `/admin/knowledge-base/imports/${preview.body.id}/apply`,
        a.auth,
      )
        .send({ asDrafts: true })
        .expect(200);
      expect(applied.body).toMatchObject({
        added: ['Imported Article'],
        updated: 1,
        skipped: 1,
      });
      const imported = await prisma.kbArticle.findUniqueOrThrow({
        where: { kbId: 'KB-E2E-IMP' },
      });
      expect(imported).toMatchObject({
        status: 'draft',
        learningObjective: ['Objective one', 'Objective two'],
      });

      await call(
        'post',
        `/admin/knowledge-base/imports/${preview.body.id}/apply`,
        a.auth,
      )
        .send({})
        .expect(409);
      const last = await call(
        'get',
        '/admin/knowledge-base/imports/latest',
        a.auth,
      ).expect(200);
      expect(last.body).toMatchObject({
        file: 'kb.csv',
        added: 1,
        updated: 1,
        skipped: 1,
      });

      // restore
      await prisma.kbArticle.update({
        where: { kbId: existing.kbId },
        data: { readTime: existing.readTime },
      });
      await prisma.kbArticle.delete({ where: { kbId: 'KB-E2E-IMP' } });
    });

    it('uploads images to MinIO (type checked by content)', async () => {
      const a = await admin();
      const res = await call('post', '/admin/uploads', a.auth)
        .field('purpose', 'case-view')
        .attach('file', PNG_1x1, 'x.png')
        .expect((r) => {
          if (r.status !== 201) throw new Error(JSON.stringify(r.body));
        });
      expect(res.body).toMatchObject({
        width: 1,
        height: 1,
        type: 'image/png',
      });
      const storage = app.get(StorageService);
      expect(res.body.url).toMatch(
        new RegExp(
          `/${storage.bucket}/case-view/\\d{4}/\\d{2}/[a-f0-9]{32}\\.png$`,
        ),
      );
      uploaded.push(res.body.url.split(`/${storage.bucket}/`)[1]);
      // Publicly readable straight from MinIO.
      const file = await fetch(res.body.url);
      expect(file.status).toBe(200);
      expect(file.headers.get('content-type')).toBe('image/png');
      expect(Buffer.from(await file.arrayBuffer()).equals(PNG_1x1)).toBe(true);

      const fake = await call('post', '/admin/uploads', a.auth)
        .field('purpose', 'case-view')
        .attach('file', Buffer.from('<svg onload=alert(1)>'), 'x.png')
        .expect(400);
      expect(fake.body.error.message).toBe('Upload a JPG, PNG or WebP image.');
      await call('post', '/admin/uploads', a.auth)
        .field('purpose', 'toolkit-pdf')
        .attach('file', PNG_1x1, 'x.pdf')
        .expect(400);
      await call('post', '/admin/uploads', a.auth)
        .field('purpose', 'video')
        .attach('file', PNG_1x1, 'x.mp4')
        .expect(400);
    });

    it('edits pricing for new purchases and validates the free plan', async () => {
      const a = await admin();
      await call('put', '/admin/pricing', a.auth).send({}).expect(400);
      await call('put', '/admin/pricing', a.auth)
        .send({ plans: {}, products: {} })
        .expect(400);
      const config = (await call('get', '/admin/pricing', a.auth).expect(200))
        .body;
      const { updatedAt: _u, ...body } = config;
      void _u;
      await call('put', '/admin/pricing', a.auth)
        .send({
          ...body,
          plans: { ...body.plans, free: { ...body.plans.free, priceAud: 5 } },
        })
        .expect(400);
      await call('put', '/admin/pricing', a.auth)
        .send({
          ...body,
          products: {
            ...body.products,
            'topup-1': { ...body.products['topup-1'], priceAud: 31.5 },
          },
        })
        .expect(200);
      expect(
        (await call('get', '/pricing').expect(200)).body.products['topup-1']
          .priceAud,
      ).toBe(31.5);
      await call('post', '/admin/pricing/restore-defaults', a.auth).expect(200);
      expect(
        (await call('get', '/pricing').expect(200)).body.products['topup-1']
          .priceAud,
      ).toBe(29);
    });

    it('manages accounts: only students and admins, super-admin rules, suspension', async () => {
      const sup = await admin('super_admin');
      const plain = await admin('admin');

      await call('post', '/admin/members', plain.auth)
        .send({ name: 'New Admin', email: `na.${Date.now()}@${DOMAIN}` })
        .expect(403);
      const newAdmin = await call('post', '/admin/members', sup.auth)
        .send({ name: 'New Admin', email: `na.${Date.now()}@${DOMAIN}` })
        .expect(201);
      expect(newAdmin.body).toMatchObject({
        role: 'admin',
        superAdmin: false,
        canSignIn: false,
      });
      expect(sent.find((m) => m.to === newAdmin.body.email)?.subject).toMatch(
        /Set up your/,
      );

      // Resend the link: super admin only, and only while there is no password.
      const setup = (id: string, auth: string) =>
        call('post', `/admin/members/${id}/setup-link`, auth);
      sent.length = 0;
      await setup(newAdmin.body.id, plain.auth).expect(403);
      expect(sent).toHaveLength(0);
      await setup(newAdmin.body.id, sup.auth).expect(200);
      expect(sent.map((m) => m.to)).toEqual([newAdmin.body.email]);
      expect(
        await prisma.passwordResetToken.count({
          where: { userId: newAdmin.body.id },
        }),
      ).toBe(1);
      await setup('nobody', sup.auth).expect(404);
      const hasPassword = await prisma.user.findUniqueOrThrow({
        where: { email: plain.email },
      });
      await setup(hasPassword.id, sup.auth).expect(409);

      await call('post', '/admin/members', sup.auth)
        .send({ name: 'Dup', email: newAdmin.body.email })
        .expect(409);
      await call('post', '/admin/members', sup.auth)
        .send({
          name: 'X',
          email: `x.${Date.now()}@${DOMAIN}`,
          role: 'educator',
        })
        .expect(400); // unknown field

      const list = await call('get', '/admin/members', plain.auth).expect(200);
      for (const m of list.body.members)
        expect(['student', 'admin']).toContain(m.role);

      // Plain admins cannot suspend admins; nobody can suspend themselves.
      await call(
        'patch',
        `/admin/members/${newAdmin.body.id}/status`,
        plain.auth,
      )
        .send({ status: 'suspended' })
        .expect(403);
      const me = await prisma.user.findUniqueOrThrow({
        where: { email: sup.email },
      });
      await call('patch', `/admin/members/${me.id}/status`, sup.auth)
        .send({ status: 'suspended' })
        .expect(403);

      // Suspending a student signs them out.
      const s = await signup();
      await call('patch', `/admin/members/${s.user.id}/status`, plain.auth)
        .send({ status: 'suspended' })
        .expect(200);
      await call('get', '/cases', s.auth).expect((r) =>
        expect([401, 403]).toContain(r.status),
      );
    });

    it('manages faculty separately from accounts', async () => {
      const a = await admin('admin');
      const fac = await call('post', '/admin/faculty', a.auth)
        .send({ name: 'Dr. E2E Faculty', credentials: 'MBBS', founding: true })
        .expect(201);
      expect(fac.body).toMatchObject({
        id: 'fac-dr-e2e-faculty',
        founding: false, // no designation → no founding
        active: true,
        caseCount: 0,
      });
      const upd = await call('patch', `/admin/faculty/${fac.body.id}`, a.auth)
        .send({ designation: 'senior-clinical-reviewer', founding: true })
        .expect(200);
      expect(upd.body).toMatchObject({
        designation: 'senior-clinical-reviewer',
        founding: true,
      });

      const picker = await call(
        'get',
        '/admin/faculty?status=active',
        a.auth,
      ).expect(200);
      expect(
        picker.body.faculty.some((f: { id: string }) => f.id === fac.body.id),
      ).toBe(true);

      await call('patch', `/admin/faculty/${fac.body.id}`, a.auth)
        .send({ active: false })
        .expect(200);
      const after = await call(
        'get',
        '/admin/faculty?status=active',
        a.auth,
      ).expect(200);
      expect(
        after.body.faculty.some((f: { id: string }) => f.id === fac.body.id),
      ).toBe(false);

      // Credited faculty can't be deleted; uncredited can.
      const credits = await call(
        'get',
        '/admin/faculty/fac-samantha-reyes/credits',
        a.auth,
      ).expect(200);
      expect(credits.body.cases.length).toBeGreaterThan(0);
      await call('delete', '/admin/faculty/fac-samantha-reyes', a.auth).expect(
        409,
      );
      await call('delete', `/admin/faculty/${fac.body.id}`, a.auth).expect(204);

      // Public attribution comes from faculty.
      const s = await signup();
      const pub = await call(
        'get',
        '/members/public?ids=fac-samantha-reyes',
        s.auth,
      ).expect(200);
      expect(JSON.stringify(pub.body)).toContain('Samantha Reyes');
      expect(JSON.stringify(pub.body)).not.toContain('@');
    });

    it('grants tokens and refunds a payment (reversing the purchase)', async () => {
      const a = await admin();
      const s = await signup();
      const grant = await call(
        'post',
        `/admin/members/${s.user.id}/tokens`,
        a.auth,
      )
        .send({ amount: 2, label: 'Goodwill credit' })
        .expect(201);
      expect(grant.body.remaining).toBe(2);
      await call('post', `/admin/members/${s.user.id}/tokens`, a.auth)
        .send({ amount: -5, label: 'Too many' })
        .expect(400);

      const checkout = await call('post', '/checkout/product', s.auth)
        .send({ productId: 'topup-3' })
        .expect(200);
      await payFor(checkout.body.paymentId);
      expect(
        (await call('get', '/me/entitlements', s.auth)).body.examiner.remaining,
      ).toBe(5);

      const refunded = await call(
        'post',
        `/admin/payments/${checkout.body.paymentId}/refund`,
        a.auth,
      ).expect(200);
      expect(refunded.body.status).toBe('refunded');
      expect(fakeStripe.refund).toHaveBeenCalledWith(
        `pi_${checkout.body.paymentId}`,
        checkout.body.paymentId,
      );
      expect(
        (await call('get', '/me/entitlements', s.auth)).body.examiner.remaining,
      ).toBe(2);
      const again = await call(
        'post',
        `/admin/payments/${checkout.body.paymentId}/refund`,
        a.auth,
      ).expect(422);
      expect(again.body.error.code).toBe('NOT_REFUNDABLE');

      const list = await call(
        'get',
        `/admin/payments?q=${encodeURIComponent(s.email)}`,
        a.auth,
      ).expect(200);
      expect(list.body.payments[0]).toMatchObject({
        status: 'refunded',
        member: { email: s.email },
      });
    });
  });
});
