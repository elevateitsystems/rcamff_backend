import { checkSignupProfile, institutionError } from './profile-rules';

describe('checkSignupProfile', () => {
  it('accepts a complete student and drops experience', () => {
    expect(
      checkSignupProfile('student', {
        profession: 'Chiropractic',
        institution: 'Curtin University',
        studyYear: 'Postgraduate',
        experience: '1–5 years',
      }),
    ).toEqual({
      ok: true,
      value: {
        profession: 'Chiropractic',
        institution: 'Curtin University',
        studyYear: 'Postgraduate',
        experience: null,
      },
    });
  });

  it('uses the frontend messages per account type', () => {
    const s = checkSignupProfile('student', {
      institution: 'Curtin University',
    });
    expect(s).toMatchObject({
      ok: false,
      message: 'Please complete your student details.',
    });
    const e = checkSignupProfile('educator', {
      profession: 'Dean',
      institution: 'Curtin University',
    });
    expect(e).toMatchObject({
      ok: false,
      message: 'Please complete your educator details.',
    });
    const p = checkSignupProfile('professional', {});
    expect(p).toMatchObject({
      ok: false,
      message: 'Please select your profession.',
    });
  });

  it('prioritises the institution-list message', () => {
    expect(
      checkSignupProfile('student', {
        profession: 'Chiropractic',
        institution: 'Fake Uni',
        studyYear: '1',
      }),
    ).toMatchObject({
      ok: false,
      message: 'Please select an institution from the list.',
    });
  });

  it('lets professionals leave workplace and experience empty', () => {
    expect(
      checkSignupProfile('professional', { profession: 'Dental' }),
    ).toEqual({
      ok: true,
      value: {
        profession: 'Dental',
        institution: null,
        studyYear: null,
        experience: null,
      },
    });
  });

  it('rejects an unknown experience range', () => {
    expect(
      checkSignupProfile('professional', {
        profession: 'Dental',
        experience: '100 years',
      }),
    ).toMatchObject({ ok: false, fields: { experience: expect.any(String) } });
  });
});

describe('institutionError', () => {
  it('only restricts students and educators', () => {
    expect(institutionError('student', 'Fake Uni')).toBeTruthy();
    expect(institutionError('educator', 'Monash University')).toBeNull();
    expect(institutionError('professional', 'Any Clinic')).toBeNull();
    expect(institutionError(null, 'Anything')).toBeNull();
  });
});
