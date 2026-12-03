import { documentTitleFor, previewRibbonText } from '../config/previewIdentity'

export function applyPreviewDocumentTitles(doc: Document, appName: string): void {
  doc.title = appName
  const apple = doc.querySelector('meta[name="apple-mobile-web-app-title"]')
  if (apple) apple.setAttribute('content', appName)
}

export function titlesFor(appEnv: string | undefined | null, previewName: string, productionTitle: string): {
  title: string
  ribbon: string | null
} {
  return {
    title: documentTitleFor(appEnv, previewName, productionTitle),
    ribbon: previewRibbonText(appEnv),
  }
}
