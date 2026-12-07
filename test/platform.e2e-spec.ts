import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { execSync } from 'child_process';
import Redis from 'ioredis';
import Stripe from 'stripe';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { REDIS } from '../src/common/redis/redis.module';
import type { MailMessage } from '../src/mail/mail.constants';
import { MailService } from '../src/mail/mail.service';
import { PasswordService } from '../src/modules/auth/password.service';
import { StripeService } from '../src/modules/billing/stripe.service';
import { StorageService } from '../src/common/storage/storage.service';
import { OpenAiService } from '../src/modules/coach/openai.service';
import { PrismaService } from '../src/prisma/prisma.service';

const ORIGIN = 'http://localhost:3000';
const COOKIE = 'wxr_sid';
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
};

/** OpenAI stand-in: the tests control the reply and inspect the prompt. */
const fakeAi = {
  configured: true,
  model: 'test-model',
  coachReply: jest.fn(),
};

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
    cookie?: string,
  ) => {
    const r = http()[method](`/api${path}`).set('Origin', ORIGIN);
    return cookie ? r.set('Cookie', cookie) : r;
  };

  const cookieOf = (res: request.Response) =>
    ([] as string[])
      .concat(res.headers['set-cookie'] ?? [])
      .find((s) => s.startsWith(`${COOKIE}=`))!
      .split(';')[0];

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
        ...over,
      })
      .expect(201);
    const res = await call('post', '/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    return { email, cookie: cookieOf(res), user };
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
    return { email, cookie: cookieOf(res) };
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
    process.env.COOKIE_SECURE = 'false';
    process.env.REDIS_DB = '15';
    execSync('npx ts-node src/cli/seed.ts --force', {
      stdio: 'ignore',
      env: { ...process.env },
    });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(StripeService)
      .useValue(fakeStripe)
      .overrideProvider(OpenAiService)
      .useValue(fakeAi)
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      logger: false,
      rawBody: true,
    });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    redis = app.get<Redis>(REDIS);
    jest.spyOn(app.get(MailService), 'send').mockImplementation(async (m) => {
      sent.push(m);
    });
    await cleanup();
  });

  beforeEach(async () => {
    sent.length = 0;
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

    it('requires a session for cases', async () => {
      await call('get', '/cases').expect(401);
    });
  });

  // ───────────── Cases & Coach Mode ─────────────

  describe('cases and coach mode', () => {
    it('lists student-safe cases with premium ones locked for free users', async () => {
      const { cookie } = await signup();
      const res = await call('get', '/cases', cookie).expect(200);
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
    });

    it('marks a coach report, stores it once, then reveals the Gold Standard', async () => {
      const { cookie } = await signup();
      await call('get', '/cases/elbow-001/gold-standard', cookie).expect(403);

      const draft = await call('post', '/me/drafts', cookie)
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
      const first = await call('post', '/me/reports/coach', cookie)
        .send(body)
        .expect(201);
      expect(first.body.feedback).toMatchObject({
        engine: 'demo-rules-v2',
        score: expect.any(Number),
        grade: expect.stringMatching(/^(HD|D|C|P|N)$/),
      });
      const again = await call('post', '/me/reports/coach', cookie)
        .send(body)
        .expect(200);
      expect(again.body.id).toBe(first.body.id);
      expect(await prisma.report.count({ where: { id: first.body.id } })).toBe(
        1,
      );

      const gold = await call(
        'get',
        '/cases/elbow-001/gold-standard',
        cookie,
      ).expect(200);
      expect(gold.body.sections.impression).toEqual(expect.any(String));

      const progress = await call('get', '/me/progress', cookie).expect(200);
      expect(progress.body).toHaveProperty('recommendedCaseId');
    });

    it('blocks coach mode on premium cases for free users (403 CASE_LOCKED)', async () => {
      const { cookie } = await signup();
      const res = await call('post', '/me/reports/coach', cookie)
        .send({ caseId: 'wrist-003', sections: { impression: 'Normal.' } })
        .expect(403);
      expect(res.body.error.code).toBe('CASE_LOCKED');
    });
  });

  // ───────────── AI Coach ─────────────

  describe('AI coach', () => {
    const ask = (cookie: string, body: Record<string, unknown>) =>
      call('post', '/coach/respond', cookie).send({
        caseId: 'elbow-001',
        domain: 'softTissues',
        ...body,
      });

    beforeEach(() => fakeAi.coachReply.mockReset());

    it('walks the help ladder with built-in guidance', async () => {
      const { cookie } = await signup();
      const q = await ask(cookie, { kind: 'stage', stage: 0 }).expect(200);
      expect(q.body).toMatchObject({
        role: 'coach',
        domain: 'softTissues',
        kind: 'question',
        title: 'Question · Soft Tissue',
        source: 'guide',
      });
      const hint = await ask(cookie, { kind: 'stage', stage: 1 }).expect(200);
      const c = await prisma.case.findUniqueOrThrow({
        where: { id: 'elbow-001' },
      });
      const hints =
        (c.coachHints as Record<string, string[]>).softTissues ?? [];
      if (hints[0]) expect(hint.body.text).toBe(hints[0]);
      const reading = await ask(cookie, { kind: 'stage', stage: 3 }).expect(
        200,
      );
      expect(reading.body.kind).toBe('resource');
      expect(reading.body.links[0].href).toMatch(/^\/knowledge-base\//);
      const terms = await ask(cookie, { kind: 'terminology' }).expect(200);
      expect(terms.body.links[0].href).toMatch(/^\/glossary\?q=/);
      expect(fakeAi.coachReply).not.toHaveBeenCalled();
    });

    it('refuses to give the diagnosis without calling the AI', async () => {
      const { cookie } = await signup();
      const res = await ask(cookie, {
        kind: 'reply',
        question: 'What is the diagnosis?',
      }).expect(200);
      expect(res.body).toMatchObject({ kind: 'refusal', source: 'guide' });
      expect(fakeAi.coachReply).not.toHaveBeenCalled();
    });

    it('answers with the AI and never sends it the diagnosis or Gold Standard', async () => {
      const { cookie } = await signup();
      fakeAi.coachReply.mockResolvedValue({
        title: 'Soft tissues on an elbow series',
        text: 'Look at the fat pads on the lateral view.',
        bullets: ['Check: anterior fat pad'],
      });
      const res = await ask(cookie, {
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
      expect(res.body.links.length).toBeGreaterThan(0);

      const [system, prompt] = fakeAi.coachReply.mock.calls[0] as [
        string,
        string,
      ];
      expect(system).toMatch(
        /Never state, guess, hint at, confirm or rule out/,
      );
      const c = await prisma.case.findUniqueOrThrow({
        where: { id: 'elbow-001' },
      });
      const gold = c.goldStandard as { sections: Record<string, string> };
      expect(prompt).not.toContain(c.pathology);
      for (const text of Object.values(gold.sections))
        if (text) expect(prompt).not.toContain(text);
      expect(prompt).toContain('<student_question>');
    });

    it('falls back to the guide if the AI reply names the pathology or fails', async () => {
      const { cookie } = await signup();
      const c = await prisma.case.findUniqueOrThrow({
        where: { id: 'elbow-001' },
      });
      fakeAi.coachReply.mockResolvedValueOnce({
        title: 'x',
        text: `This looks like ${c.pathology}.`,
        bullets: [],
      });
      const leak = await ask(cookie, {
        kind: 'reply',
        question: 'How do I search the bones?',
        domain: 'bones',
      }).expect(200);
      expect(leak.body.source).toBe('guide');
      expect(JSON.stringify(leak.body).toLowerCase()).not.toContain(
        c.pathology.toLowerCase(),
      );

      fakeAi.coachReply.mockResolvedValueOnce(null);
      const down = await ask(cookie, {
        kind: 'check',
        sectionText: 'Fat pads are not elevated.',
      }).expect(200);
      expect(down.body).toMatchObject({ kind: 'check', source: 'guide' });
    });

    it('is only available on cases the student can open', async () => {
      const { cookie } = await signup();
      const res = await ask(cookie, {
        caseId: 'wrist-003',
        kind: 'stage',
        stage: 0,
      }).expect(403);
      expect(res.body.error.code).toBe('CASE_LOCKED');
      await ask(cookie, { kind: 'reply' }).expect(400); // question required
    });
  });

  // ───────────── Billing, Stripe webhook, referrals ─────────────

  describe('billing', () => {
    it('buys a Semester Pass via checkout + signed webhook and rewards the referrer once', async () => {
      const referrer = await signup();
      const code = (
        await call('get', '/me/referrals', referrer.cookie).expect(200)
      ).body.code;
      const buddy = await signup({ referralCode: code });

      const joined = await call('get', '/me/referrals', referrer.cookie).expect(
        200,
      );
      expect(joined.body.referrals[0]).toMatchObject({
        email: buddy.email,
        status: 'joined',
      });

      const checkout = await call('post', '/checkout/plan', buddy.cookie)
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

      const ent = await call('get', '/me/entitlements', buddy.cookie).expect(
        200,
      );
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

      const ref = await call('get', '/me/referrals', referrer.cookie).expect(
        200,
      );
      expect(ref.body.tokensEarned).toBe(3);

      const ledger = await call('get', '/me/billing', buddy.cookie).expect(200);
      expect(ledger.body.payments).toHaveLength(1);
      expect(ledger.body.payments[0]).toMatchObject({
        status: 'paid',
        amountAud: 99,
      });
      expect(
        sent.some((m) => m.to === buddy.email && /receipt/i.test(m.subject)),
      ).toBe(true);

      // Premium cases unlock.
      const cases = await call('get', '/cases', buddy.cookie).expect(200);
      expect(
        cases.body.cases.every((c: { locked: boolean }) => !c.locked),
      ).toBe(true);

      // Downgrading to Free is blocked while the pass is active.
      const down = await call('post', '/checkout/plan', buddy.cookie)
        .send({ planId: 'free' })
        .expect(422);
      expect(down.body.error.code).toBe('PLAN_ACTIVE');
    });

    it('starts an Examiner attempt once per case and charges a single token', async () => {
      const s = await signup();
      const checkout = await call('post', '/checkout/product', s.cookie)
        .send({ productId: 'topup-1' })
        .expect(200);
      await payFor(checkout.body.paymentId);

      const first = await call('post', '/me/exam-attempts', s.cookie)
        .send({ caseId: 'elbow-001' })
        .expect(201);
      expect(first.body.charged).toBe(true);
      const resumed = await call('post', '/me/exam-attempts', s.cookie)
        .send({ caseId: 'elbow-001' })
        .expect(200);
      expect(resumed.body.charged).toBe(false);

      const id = first.body.attempt.id;
      await call('patch', `/me/exam-attempts/${id}`, s.cookie)
        .send({ text: 'AP and lateral views.', impression: '' })
        .expect(200);
      await call('post', `/me/exam-attempts/${id}/submit`, s.cookie)
        .send({
          text: 'AP and lateral views. Joint effusion.',
          impression: 'Occult radial head fracture.',
        })
        .expect(200);

      const none = await call('post', '/me/exam-attempts', s.cookie)
        .send({ caseId: 'knee-002' })
        .expect(422);
      expect(none.body.error.code).toBe('NO_EXAMINER_ATTEMPTS');
    });
  });

  // ───────────── Admin ─────────────

  describe('admin', () => {
    it('is admin-only', async () => {
      const { cookie } = await signup();
      await call('get', '/admin/dashboard', cookie).expect(403);
      await call('get', '/admin/dashboard').expect(401);
    });

    it('returns dashboard counts', async () => {
      const a = await admin();
      const res = await call('get', '/admin/dashboard', a.cookie).expect(200);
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
        await call('get', '/admin/cases/elbow-001', a.cookie).expect(200)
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
      const r1 = await call('post', '/admin/cases', a.cookie)
        .send(badRubric)
        .expect(400);
      expect(r1.body.error.message).toMatch(/Rubric points must total 100/);

      const same = await call('post', '/admin/cases', a.cookie)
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

      await call('post', '/admin/cases', a.cookie).send(input).expect(409); // code taken

      const created = await call('post', '/admin/cases', a.cookie)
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
      await call('get', '/cases/e2e-case', student.cookie).expect(404);
      await call('patch', '/admin/cases/e2e-case/status', a.cookie)
        .send({ status: 'published' })
        .expect(200);
      await call('get', '/cases/e2e-case', student.cookie).expect(200);

      await call('delete', '/admin/cases/e2e-case', a.cookie).expect(204);
      await call('get', '/admin/cases/e2e-case', a.cookie).expect(404);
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
      const created = await call('post', '/admin/articles', a.cookie)
        .send(body)
        .expect(201);
      expect(created.body.slug).toBe('e2e-test-article');
      const r = await call('put', '/admin/articles/e2e-test-article', a.cookie)
        .send({ ...body, kbId: 'KB-E2E-002' })
        .expect(400);
      expect(r.body.error.fields).toHaveProperty('kbId');
      await call('get', '/knowledge-base/e2e-test-article').expect(404); // draft
      await call('delete', '/admin/articles/e2e-test-article', a.cookie).expect(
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
        a.cookie,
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
        a.cookie,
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
        a.cookie,
      )
        .send({})
        .expect(409);
      const last = await call(
        'get',
        '/admin/knowledge-base/imports/latest',
        a.cookie,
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
      const res = await call('post', '/admin/uploads', a.cookie)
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

      const fake = await call('post', '/admin/uploads', a.cookie)
        .field('purpose', 'case-view')
        .attach('file', Buffer.from('<svg onload=alert(1)>'), 'x.png')
        .expect(400);
      expect(fake.body.error.message).toBe('Upload a JPG, PNG or WebP image.');
      await call('post', '/admin/uploads', a.cookie)
        .field('purpose', 'toolkit-pdf')
        .attach('file', PNG_1x1, 'x.pdf')
        .expect(400);
      await call('post', '/admin/uploads', a.cookie)
        .field('purpose', 'video')
        .attach('file', PNG_1x1, 'x.mp4')
        .expect(400);
    });

    it('edits pricing for new purchases and validates the free plan', async () => {
      const a = await admin();
      const config = (await call('get', '/admin/pricing', a.cookie).expect(200))
        .body;
      const { updatedAt: _u, ...body } = config;
      void _u;
      await call('put', '/admin/pricing', a.cookie)
        .send({
          ...body,
          plans: { ...body.plans, free: { ...body.plans.free, priceAud: 5 } },
        })
        .expect(400);
      await call('put', '/admin/pricing', a.cookie)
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
      await call('post', '/admin/pricing/restore-defaults', a.cookie).expect(
        200,
      );
      expect(
        (await call('get', '/pricing').expect(200)).body.products['topup-1']
          .priceAud,
      ).toBe(29);
    });

    it('manages accounts: only students and admins, super-admin rules, suspension', async () => {
      const sup = await admin('super_admin');
      const plain = await admin('admin');

      await call('post', '/admin/members', plain.cookie)
        .send({ name: 'New Admin', email: `na.${Date.now()}@${DOMAIN}` })
        .expect(403);
      const newAdmin = await call('post', '/admin/members', sup.cookie)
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
      await call('post', '/admin/members', sup.cookie)
        .send({ name: 'Dup', email: newAdmin.body.email })
        .expect(409);
      await call('post', '/admin/members', sup.cookie)
        .send({
          name: 'X',
          email: `x.${Date.now()}@${DOMAIN}`,
          role: 'educator',
        })
        .expect(400); // unknown field

      const list = await call('get', '/admin/members', plain.cookie).expect(
        200,
      );
      for (const m of list.body.members)
        expect(['student', 'admin']).toContain(m.role);

      // Plain admins cannot suspend admins; nobody can suspend themselves.
      await call(
        'patch',
        `/admin/members/${newAdmin.body.id}/status`,
        plain.cookie,
      )
        .send({ status: 'suspended' })
        .expect(403);
      const me = await prisma.user.findUniqueOrThrow({
        where: { email: sup.email },
      });
      await call('patch', `/admin/members/${me.id}/status`, sup.cookie)
        .send({ status: 'suspended' })
        .expect(403);

      // Suspending a student signs them out.
      const s = await signup();
      await call('patch', `/admin/members/${s.user.id}/status`, plain.cookie)
        .send({ status: 'suspended' })
        .expect(200);
      await call('get', '/cases', s.cookie).expect((r) =>
        expect([401, 403]).toContain(r.status),
      );
    });

    it('manages faculty separately from accounts', async () => {
      const a = await admin('admin');
      const fac = await call('post', '/admin/faculty', a.cookie)
        .send({ name: 'Dr. E2E Faculty', credentials: 'MBBS', founding: true })
        .expect(201);
      expect(fac.body).toMatchObject({
        id: 'fac-dr-e2e-faculty',
        founding: false, // no designation → no founding
        active: true,
        caseCount: 0,
      });
      const upd = await call('patch', `/admin/faculty/${fac.body.id}`, a.cookie)
        .send({ designation: 'senior-clinical-reviewer', founding: true })
        .expect(200);
      expect(upd.body).toMatchObject({
        designation: 'senior-clinical-reviewer',
        founding: true,
      });

      const picker = await call(
        'get',
        '/admin/faculty?status=active',
        a.cookie,
      ).expect(200);
      expect(
        picker.body.faculty.some((f: { id: string }) => f.id === fac.body.id),
      ).toBe(true);

      await call('patch', `/admin/faculty/${fac.body.id}`, a.cookie)
        .send({ active: false })
        .expect(200);
      const after = await call(
        'get',
        '/admin/faculty?status=active',
        a.cookie,
      ).expect(200);
      expect(
        after.body.faculty.some((f: { id: string }) => f.id === fac.body.id),
      ).toBe(false);

      // Credited faculty can't be deleted; uncredited can.
      const credits = await call(
        'get',
        '/admin/faculty/fac-samantha-reyes/credits',
        a.cookie,
      ).expect(200);
      expect(credits.body.cases.length).toBeGreaterThan(0);
      await call(
        'delete',
        '/admin/faculty/fac-samantha-reyes',
        a.cookie,
      ).expect(409);
      await call('delete', `/admin/faculty/${fac.body.id}`, a.cookie).expect(
        204,
      );

      // Public attribution comes from faculty.
      const s = await signup();
      const pub = await call(
        'get',
        '/members/public?ids=fac-samantha-reyes',
        s.cookie,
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
        a.cookie,
      )
        .send({ amount: 2, label: 'Goodwill credit' })
        .expect(201);
      expect(grant.body.remaining).toBe(2);
      await call('post', `/admin/members/${s.user.id}/tokens`, a.cookie)
        .send({ amount: -5, label: 'Too many' })
        .expect(400);

      const checkout = await call('post', '/checkout/product', s.cookie)
        .send({ productId: 'topup-3' })
        .expect(200);
      await payFor(checkout.body.paymentId);
      expect(
        (await call('get', '/me/entitlements', s.cookie)).body.examiner
          .remaining,
      ).toBe(5);

      const refunded = await call(
        'post',
        `/admin/payments/${checkout.body.paymentId}/refund`,
        a.cookie,
      ).expect(200);
      expect(refunded.body.status).toBe('refunded');
      expect(fakeStripe.refund).toHaveBeenCalledWith(
        `pi_${checkout.body.paymentId}`,
        checkout.body.paymentId,
      );
      expect(
        (await call('get', '/me/entitlements', s.cookie)).body.examiner
          .remaining,
      ).toBe(2);
      const again = await call(
        'post',
        `/admin/payments/${checkout.body.paymentId}/refund`,
        a.cookie,
      ).expect(422);
      expect(again.body.error.code).toBe('NOT_REFUNDABLE');

      const list = await call(
        'get',
        `/admin/payments?q=${encodeURIComponent(s.email)}`,
        a.cookie,
      ).expect(200);
      expect(list.body.payments[0]).toMatchObject({
        status: 'refunded',
        member: { email: s.email },
      });
    });
  });
});
