// Fetches the source a contract claims to be built from, as published on Sourcify. Sourcify is only
// where the candidate comes from: whether it matches is for the verifiers to decide.

/** A solc standard-JSON build of one contract, the shape verifiers accept. */
export type SourceBundleJson = {
  compilerVersion: string
  contract: string
  input: { language: string; sources: Record<string, { content?: string }>; settings?: Record<string, unknown> }
}

export async function fetchSourcifyBundle(chainId: bigint | number, address: string): Promise<SourceBundleJson> {
  const url = `https://sourcify.dev/server/v2/contract/${chainId}/${address}?fields=stdJsonInput,compilation`
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Sourcify answered HTTP ${response.status} for ${address} on chain ${chainId}.`)
  const body = (await response.json()) as {
    stdJsonInput?: SourceBundleJson["input"]
    compilation?: { compilerVersion?: string; fullyQualifiedName?: string }
  }
  const { compilerVersion, fullyQualifiedName } = body.compilation ?? {}
  if (body.stdJsonInput === undefined || compilerVersion === undefined || fullyQualifiedName === undefined) {
    throw new Error(`Sourcify has no complete source for ${address} on chain ${chainId}.`)
  }
  return { compilerVersion, contract: fullyQualifiedName, input: body.stdJsonInput }
}

/**
 * The demo's tampered source: one token changed in one file. Throws unless the text occurs exactly
 * once, so the change is always the one described.
 */
export function tamperSource(bundle: SourceBundleJson, from: string, to: string): SourceBundleJson {
  const hits = Object.entries(bundle.input.sources).filter(([, file]) => file.content?.split(from).length === 2)
  const total = Object.values(bundle.input.sources).reduce((sum, file) => sum + ((file.content?.split(from).length ?? 1) - 1), 0)
  const [hit] = hits
  if (hit === undefined || total !== 1) throw new Error(`"${from}" must occur exactly once in the source; it occurs ${total} times.`)
  const [path, file] = hit
  return {
    ...bundle,
    input: { ...bundle.input, sources: { ...bundle.input.sources, [path]: { content: file.content?.replace(from, to) } } },
  }
}
