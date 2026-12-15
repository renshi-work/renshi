import { useCallback, useState, type ReactNode } from 'react'
import { FilePage, documentMediaSrc, keptOpenFiles, type DiskFile, type OpenElsewhere, type PageHeaderProps } from '../../../features/files/renderer'
import type { FileContent } from '../../../features/files/shared'
import type { Upload } from '../shared'
import { ArtifactLightbox } from '@/components/ArtifactLightbox'
import { artifactFileUrl } from '@/lib/artifacts'
import { uploadsClient } from './client'

/** A copy never changes: one version. */
const diskFile = (file: FileContent): DiskFile => ({ ...file, version: 'copy' })

const uploadFiles = (sessionId: string) =>
  keptOpenFiles(`uploads:${sessionId}`, () => ({
    saving: 'never',
    read: async (id) => {
      const slash = id.indexOf('/')
      return diskFile(await uploadsClient.text(sessionId, id.slice(0, slash), id.slice(slash + 1) || undefined))
    }
  }))

/** An upload, or a file inside an uploaded folder (`file`), on the shared page: read-only, a picture opening in full. */
export function UploadFilePage({
  sessionId,
  upload,
  file = '',
  header,
  elsewhere,
  error,
  footer
}: {
  sessionId: string
  upload: Upload
  file?: string
  header: PageHeaderProps | null
  elsewhere: OpenElsewhere
  error?: string
  footer?: ReactNode
}) {
  const path = file ? `${upload.file}/${file}` : (upload.file ?? upload.name)
  const [lightbox, setLightbox] = useState<number | null>(null)
  const media = useCallback((src: string) => documentMediaSrc(path, src, (at) => artifactFileUrl(sessionId, upload.id, at)), [sessionId, upload.id, path])
  return (
    <>
      <FilePage
        files={uploadFiles(sessionId)}
        id={`${upload.id}/${file}`}
        path={path}
        mimeType={file ? undefined : upload.mimeType}
        header={header}
        mediaUrl={artifactFileUrl(sessionId, upload.id, path)}
        onOpenImage={() => setLightbox(0)}
        documentMedia={media}
        elsewhere={elsewhere}
        error={error}
        footer={footer}
      />
      <ArtifactLightbox sessionId={sessionId} artifactId={upload.id} images={[{ file: path, title: path }]} index={lightbox} onIndexChange={setLightbox} />
    </>
  )
}
