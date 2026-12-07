import { fieldLabel, friendlyMessage } from './validation.pipe';

describe('validation messages', () => {
  it.each([
    ['studyYear', 'Study year'],
    ['patient.age', 'Age'],
    ['views.0', 'Item 1'],
    ['name', 'Name'],
  ])('labels %s as "%s"', (path, label) => {
    expect(fieldLabel(path)).toBe(label);
  });

  it.each([
    ['property name should not exist', '"name" is not an allowed field.'],
    [
      'name must be shorter than or equal to 120 characters',
      'Name must be at most 120 characters.',
    ],
    ['name should not be empty', 'Name is required.'],
    ['name must be a string', 'Name must be text.'],
    ['name must not be greater than 100', 'Name must be at most 100.'],
    [
      'name must be one of the following values: a, b',
      'Name must be one of: a, b.',
    ],
    ['each value in name must be a string', 'Each item in name must be text.'],
    ['name must match /^x$/ regular expression', 'Name has an invalid format.'],
  ])('rewrites "%s"', (raw, friendly) => {
    expect(friendlyMessage('name', 'name', raw)).toBe(friendly);
  });

  it('labels nested paths by their own name', () => {
    expect(
      friendlyMessage(
        'patient.studyYear',
        'studyYear',
        'studyYear must be a string',
      ),
    ).toBe('Study year must be text.');
  });

  it('keeps messages a DTO sets itself', () => {
    expect(
      friendlyMessage('email', 'email', 'Enter a valid email address.'),
    ).toBe('Enter a valid email address.');
  });
});
