import type { ReportSections } from '../../src/modules/practice/marking/engine';

/**
 * Student reports for the AI evaluation, one pair per seed case.
 * `denied`: replaces these Gold Standard sections, so only the main diagnosis is wrong.
 * `reworded`: the whole Gold Standard in different, correct words.
 */
export const REPORTS: Record<
  string,
  { denied: ReportSections; reworded: Required<ReportSections> }
> = {
  'elbow-001': {
    denied: {
      bones:
        'The cortical margins of the radial head and neck are smooth. No radial head fracture. No other fracture is identified. Normal bone density.',
      impression:
        'No radial head fracture. Elbow joint effusion. Alignment is maintained.',
    },
    reworded: {
      adequacy:
        'Frontal and lateral views of the right elbow. The lateral is well positioned with about a right angle of flexion. Exposure is satisfactory for bone and soft tissues.',
      alignment:
        'On the lateral, a line along the anterior humeral cortex passes through the middle third of the capitellum. The line along the radial neck points to the capitellum on each view. The joint is not dislocated or subluxed.',
      bones:
        'Undisplaced break of the radial head: a small step in the cortex with a faint lucent line where the head meets the neck. The remaining bones are intact with no further fracture.',
      cartilage:
        'Joint space width is maintained and the joint surfaces match normally.',
      softTissues:
        'The anterior fat pad is lifted (sail sign) and the posterior fat pad can be seen, in keeping with fluid in the joint.',
      impression:
        'Undisplaced fracture of the radial head with an elbow joint effusion.',
    },
  },
  'knee-002': {
    denied: {
      impression:
        'Normal knee. No osteoarthritis in the medial compartment. No acute bony abnormality.',
    },
    reworded: {
      adequacy:
        'Standing frontal and lateral views of the left knee, well positioned and well exposed.',
      alignment: 'Slight bow-leg (varus) alignment. The joint is not subluxed.',
      bones:
        'Osteophytes at the margins of the medial and patellofemoral compartments, with increased density of the subchondral bone of the medial tibial plateau. No fracture seen.',
      cartilage:
        'The medial tibiofemoral space is moderately reduced. The lateral space is maintained.',
      softTissues:
        'No fluid in the suprapatellar region. No calcification in the soft tissues.',
      impression:
        'Moderate degenerative change (osteoarthritis) of the medial compartment. No acute bone injury.',
    },
  },
  'wrist-003': {
    denied: {
      bones:
        'No fracture of the distal radius. Avulsion fracture of the ulnar styloid. Generalised osteopenia.',
      impression:
        "No Colles' fracture and no distal radius fracture. Ulnar styloid avulsion. Orthopaedic review is recommended.",
    },
    reworded: {
      adequacy:
        'Posteroanterior and lateral views of the right wrist with satisfactory positioning and exposure.',
      alignment:
        'The distal fragment is tilted dorsally and shifted dorsally. The carpal bones are normally aligned.',
      bones:
        'Transverse fracture through the metaphysis of the distal radius that does not reach the joint surface. The tip of the ulnar styloid is also fractured.',
      cartilage:
        'The fracture spares the radiocarpal joint. The distal radioulnar joint is congruent.',
      softTissues:
        'Swelling over the dorsum of the wrist, and the pronator quadratus fat plane is displaced.',
      impression:
        "Colles' fracture of the distal radius with dorsal tilt and displacement, plus a fracture of the ulnar styloid. Refer to orthopaedics.",
    },
  },
  'chest-004': {
    denied: {
      softTissues:
        'Focal airspace opacity in the right mid zone with air bronchograms, obscuring the right heart border. The left lung is clear. The costophrenic angles are sharp.',
      impression:
        'No consolidation in the right middle lobe. No pneumonia. A follow-up radiograph is recommended.',
    },
    reworded: {
      adequacy:
        'Upright PA and lateral chest views, with a good breath in and no rotation.',
      alignment:
        'The trachea is midline with no loss of lung volume. No fluid or air in the pleural spaces.',
      bones: 'No fractured ribs. The visible skeleton looks unremarkable.',
      cartilage:
        'The heart is not enlarged and the mediastinum is not shifted.',
      softTissues:
        'Patchy airspace opacification in the right mid zone containing air bronchograms, with loss of the right heart border. Both costophrenic angles are clear and sharply defined.',
      impression:
        'Consolidation of the right middle lobe, consistent with pneumonia. Repeat the chest radiograph after treatment.',
    },
  },
  'ankle-005': {
    denied: {
      bones:
        'No fracture of the distal fibula at the level of the syndesmosis. The medial and posterior malleoli are intact. The talar dome is intact.',
      impression:
        'No fibular fracture. Congruent mortise. Recommend clinical or weight-bearing assessment of stability.',
    },
    reworded: {
      adequacy:
        'Frontal, mortise and lateral views of the left ankle, all well positioned.',
      alignment:
        'The mortise is symmetrical, the talus has not shifted, and the medial clear space is not widened.',
      bones:
        'Oblique break in the lower fibula at syndesmotic level, i.e. Weber type B. The medial malleolus is intact.',
      cartilage:
        'The tibiotalar space is even throughout and the talar dome is smooth and intact.',
      softTissues:
        'Swelling on the outer side of the ankle and a small joint effusion.',
      impression:
        'Weber B fracture of the distal fibula. The ankle mortise remains congruent. Stability should be assessed clinically or with weight-bearing views.',
    },
  },
  'shoulder-006': {
    denied: {
      alignment:
        'The humeral head is centred on the glenoid on both projections. No glenohumeral dislocation. The acromioclavicular joint is aligned.',
      impression:
        'No glenohumeral dislocation. Hill-Sachs lesion. Follow-up radiographs are recommended.',
    },
    reworded: {
      adequacy:
        'AP and Y views of the right shoulder. Pain limits positioning, but the images are diagnostic.',
      alignment:
        'The humeral head has moved forwards and downwards out of the glenoid to lie under the coracoid: an anterior dislocation of the glenohumeral joint. The AC joint is normally aligned.',
      bones:
        'Impaction defect in the posterolateral part of the humeral head (Hill-Sachs). The glenoid rim shows no fracture.',
      cartilage:
        'The glenohumeral surfaces are no longer congruent. The AC joint is normal.',
      softTissues:
        'Swelling of the soft tissues about the shoulder. The lung apex included on the image is clear.',
      impression:
        'Anterior shoulder dislocation with a Hill-Sachs defect. Repeat radiographs after reduction.',
    },
  },
  'chest-007': {
    denied: {
      softTissues:
        'No visceral pleural line. Lung markings reach the chest wall on both sides. No subcutaneous emphysema. The costophrenic angles are sharp.',
      impression:
        'No pneumothorax. No signs of tension. Urgent clinical review is recommended.',
    },
    reworded: {
      adequacy:
        'One upright PA chest view with a full inspiration and no rotation.',
      alignment: 'Midline trachea. No fluid in the pleural space.',
      bones: 'The ribs are intact.',
      cartilage: 'The mediastinum is not displaced. The heart is not enlarged.',
      softTissues:
        'On the left the edge of the visceral pleura is visible and there are no lung markings beyond it. No air in the subcutaneous tissues. Sharp costophrenic angles.',
      impression:
        'Large pneumothorax on the left. Nothing to suggest tension. Needs urgent clinical assessment.',
    },
  },
  'knee-008': {
    denied: {
      softTissues:
        'No fat-fluid level in the suprapatellar bursa. No lipohaemarthrosis.',
      impression:
        'No lipohaemarthrosis. Intra-articular fracture of the tibial plateau is suspected. CT is recommended.',
    },
    reworded: {
      adequacy:
        'One cross-table lateral of the right knee taken with a horizontal beam. Having only one view limits the assessment.',
      alignment:
        'The patella sits normally on the femur and the tibia is not subluxed.',
      bones:
        'The cortex at the front of the tibial plateau is slightly irregular, which raises concern for a plateau fracture.',
      cartilage: 'The joint spaces cannot be fully assessed on this one view.',
      softTissues:
        'A layer of fat floating on fluid in the suprapatellar bursa: lipohaemarthrosis.',
      impression:
        'Lipohaemarthrosis, which implies a fracture into the joint, probably of the tibial plateau. Suggest CT.',
    },
  },
};
