export async function demo(kind: string): Promise<Uint8Array> {
  const res = await fetch(`/tests/.demo/${kind}.sav`);
  if (!res.ok) throw new Error(`No demo save "${kind}". Run npm run demos first.`);
  return new Uint8Array(await res.arrayBuffer());
}
