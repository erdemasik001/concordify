// Test helper, written for Concordify: fetches a candidate source bundle from Sourcify's public API.
// Sourcify is only where the candidate comes from; whether it matches is for the engine to decide.
import type { SolcInput, SourceBundle, Target } from "../src"

export async function fetchSourcifyBundle(target: Target): Promise<SourceBundle> {
  const url = `https://sourcify.dev/server/v2/contract/${target.chainId}/${target.address}?fields=stdJsonInput,compilation`
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Sourcify answered HTTP ${response.status} for ${target.address}`)
  const body = (await response.json()) as {
    stdJsonInput?: SolcInput
    compilation?: { compilerVersion?: string; fullyQualifiedName?: string }
  }
  const { compilerVersion, fullyQualifiedName } = body.compilation ?? {}
  if (body.stdJsonInput === undefined || compilerVersion === undefined || fullyQualifiedName === undefined) {
    throw new Error(`Sourcify has no complete source for ${target.address}`)
  }
  return { compilerVersion, contract: fullyQualifiedName, input: body.stdJsonInput }
}
