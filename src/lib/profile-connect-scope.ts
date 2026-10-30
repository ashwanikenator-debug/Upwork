export type ProfileWorkspace='clients'|'bidding'

export function connectionAttemptMatches(attempt:{startedBy:string;workspace?:ProfileWorkspace},userId:string,workspace:ProfileWorkspace) {
  return attempt.startedBy===userId && (attempt.workspace ?? 'clients')===workspace
}
