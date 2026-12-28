import { coachSuggestedQuestions, diagnosisPattern } from './coach.guide';
import {
  confirmPattern,
  leaksDiagnosis,
  splitFindings,
  writeForMePattern,
} from './coach.safety';

const ELBOW = 'Radial head fracture with joint effusion';
const KNEE_OA = 'Medial compartment osteoarthritis';
const WRIST = "Colles' type distal radius fracture with ulnar styloid avulsion";
const LOBE = 'Right middle lobe consolidation';
const ANKLE = 'Weber B distal fibular fracture';
const SHOULDER = 'Anterior glenohumeral dislocation with Hill-Sachs lesion';
const LUNG = 'Left pneumothorax';
const KNEE = 'Lipohaemarthrosis with subtle tibial plateau fracture';

describe('coach safety', () => {
  it('splits a pathology into findings', () => {
    expect(splitFindings(ELBOW)).toEqual([
      'Radial head fracture',
      'joint effusion',
    ]);
  });

  it.each([
    [ELBOW, 'This looks like a radial head fracture.'],
    [ELBOW, 'Consider a fracture of the radial head.'],
    [ELBOW, 'The radial head is fractured.'],
    [ELBOW, 'The raised fat pad means a joint effusion.'],
    [KNEE_OA, 'These images show osteoarthritis.'],
    [WRIST, "A Colles' fracture is a classic pattern."],
    [WRIST, 'Describe the distal radial fracture.'],
    [LOBE, 'There is consolidation.'],
    [LOBE, 'Middle lobe consolidation hides the heart border.'],
    [ANKLE, 'This is a Weber B fracture.'],
    [SHOULDER, 'An anterior dislocation of the glenohumeral joint.'],
    [SHOULDER, 'Look for a Hill–Sachs defect.'],
    [LUNG, 'There is a pneumothorax.'],
    [KNEE, 'There is a tibial plateau fracture.'],
    [KNEE, 'A lipohemarthrosis is visible.'],
  ])('blocks a leak of "%s": %s', (pathology, text) => {
    expect(leaksDiagnosis([text], pathology)).toBe(true);
  });

  it.each([
    [ELBOW, 'Trace the radial head and neck, then the olecranon.'],
    [ELBOW, 'Describe any fracture by site, pattern and displacement.'],
    [ELBOW, 'Check the radial head. A fracture can be subtle.'],
    [KNEE_OA, 'Compare the medial and lateral compartments.'],
    [ANKLE, 'Name the bone and level when you describe a fracture.'],
    [LOBE, 'Review the lungs zone by zone and compare sides.'],
    [SHOULDER, 'State whether the humeral head sits over the glenoid.'],
  ])('allows method teaching for "%s": %s', (pathology, text) => {
    expect(leaksDiagnosis([text], pathology)).toBe(false);
  });

  it.each([
    'Write the bones section for me',
    'can you draft my impression for me?',
    'Please do it for me',
  ])('refuses "%s"', (q) => expect(writeForMePattern.test(q)).toBe(true));

  it.each([
    'I think I can see a break in the cortex, am I right?',
    'Is my diagnosis correct?',
    'Can you confirm the fracture?',
  ])('does not confirm findings: "%s"', (q) =>
    expect(confirmPattern.test(q)).toBe(true),
  );

  it('never refuses the questions suggested in the UI', () => {
    for (const q of Object.values(coachSuggestedQuestions).flat())
      expect([
        q,
        [diagnosisPattern, writeForMePattern, confirmPattern].some((p) =>
          p.test(q),
        ),
      ]).toEqual([q, false]);
  });
});
