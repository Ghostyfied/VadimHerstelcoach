/** The address of the team's page of a client's training, as the router has it. */
export function teamTrainingAddress(clientId: string, trainingId: string): string {
  return `/clients/${encodeURIComponent(clientId)}/trainings/${encodeURIComponent(trainingId)}`;
}
