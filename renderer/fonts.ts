export async function hasNotoSansJP() {
  const face = new FontFace('Noto Sans JP', 'local("Noto Sans JP Bold"), local("NotoSansJP-Bold"), local("Noto Sans JP")', { weight: '700' })
  try {
    document.fonts.add(await face.load())
    await document.fonts.ready
    return true
  } catch {
    await document.fonts.ready
    return false
  }
}
