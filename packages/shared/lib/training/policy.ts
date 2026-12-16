/**
 * Training data consent policy (display copy + version).
 * The version is stored on every consent record and sample; changing the policy
 * requires bumping the version so older consents stop applying.
 */
export const TRAINING_POLICY_VERSION = "2026-12-training-v1";

export const TRAINING_POLICY_SUMMARY =
  "You can allow Everpaw to use what you write about this pet, the AI's initial extraction, and the version you finally confirm — de-identified — to improve the model. Original photos stay in your private storage and never enter the training set directly. You can turn this off anytime; new records stop entering the training set and existing samples are removed from the training dataset.";

export const TRAINING_POLICY_POINTS = [
  "Only data you explicitly authorize is used. Without consent, nothing is collected.",
  "Training exports are automatically de-identified: email, phone, national ID and bank card numbers.",
  "Health-related descriptions are treated as owner observations, never as diagnostic evidence.",
  "When you turn consent off, historical samples disappear from the training dataset view immediately.",
];