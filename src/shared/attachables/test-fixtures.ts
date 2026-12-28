/**
 * One or more Attachables of every kind, for the kinds registry's tests in each process (the old per-kind switches'
 * outputs are kept as snapshots of these). Paths point nowhere, so files are never found.
 */
import type { Attachable, AttachableKind } from '.'
import type { BrowserId, ChatId } from '../core/ids'

const page = { url: 'https://shop.test/checkout', title: 'Checkout', viewport: { width: 1280, height: 800, dpr: 2, preset: 'fit' as const }, scroll: { x: 0, y: 120 } }
const element = {
  description: 'button "Pay"',
  tag: 'button',
  selector: '#pay',
  locator: "getByRole('button', { name: 'Pay' })",
  html: '<button id="pay">Pay</button>',
  rect: { x: 10, y: 20, width: 80, height: 32 },
  components: ['PayButton', 'Checkout']
}
const testCase = { id: 't1', title: 'pays with a card', describes: ['checkout'], file: 'e2e/checkout.spec.ts', line: 12, column: 3, tags: ['smoke'], projects: [] }
const failedRun = {
  caseId: 't1',
  title: 'pays with a card',
  describes: ['checkout'],
  file: 'e2e/checkout.spec.ts',
  line: 12,
  status: 'failed' as const,
  results: [
    {
      project: '',
      status: 'failed' as const,
      outcome: 'unexpected' as const,
      retry: 0,
      durationMs: 1200,
      errors: [{ message: 'Expected "Paid"' }],
      attachments: [{ name: 'screenshot', contentType: 'image/png', path: 'output/test-failed-1.png' }]
    }
  ]
}

const chat = 'c1' as ChatId

export const FIXTURES: Attachable[] = [
  {
    kind: 'recording',
    id: 'rec',
    dir: '/nowhere/recordings/rec',
    createdAt: 0,
    capturedIn: chat,
    video: 'recording.mp4',
    startedAt: 0,
    durationMs: 75_000,
    startUrl: 'https://shop.test/',
    steps: [
      { at: 1000, kind: 'click', text: 'Click button "Pay"', url: 'https://shop.test/', frame: 'frames/1.jpg' },
      { at: 3000, kind: 'fill', text: 'Fill "Card"', url: 'https://shop.test/' }
    ],
    issues: [{ at: 2000, kind: 'console', text: 'TypeError: x is undefined', url: 'https://shop.test/' }]
  },
  { kind: 'annotation', id: 'note', dir: '/nowhere/annotations/note', createdAt: 0, feedback: 'This button\ndoes nothing', page, element, screenshot: 'screenshot.jpg' },
  {
    kind: 'screenshot',
    id: 'shot',
    dir: '/nowhere/screenshots/shot',
    createdAt: 0,
    page,
    scope: 'area',
    rect: { x: 5, y: 6, width: 344, height: 268 },
    marks: { boxes: 1, arrows: 2, blurs: 1, numbers: 0, highlights: 0, texts: ['here'] },
    image: 'screenshot-a.png',
    size: { width: 688, height: 536 },
    thumbnail: 'thumbnail-a.jpg'
  },
  {
    kind: 'screenshot',
    id: 'pasted',
    dir: '/nowhere/screenshots/pasted',
    createdAt: 0,
    scope: 'image',
    rect: { x: 0, y: 0, width: 100, height: 50 },
    marks: { boxes: 0, arrows: 0, blurs: 0 },
    image: 'screenshot-b.png',
    size: { width: 100, height: 50 },
    name: 'diagram.png'
  },
  {
    kind: 'test-batch',
    id: 'batch',
    dir: '/nowhere/test-batches/batch',
    createdAt: 0,
    number: 3,
    status: 'failed',
    finishedAt: 5000,
    config: 'playwright.config.ts',
    command: 'npx playwright test',
    selected: true,
    runs: [failedRun],
    log: 'output.log'
  },
  { kind: 'test-cases', id: 'cases', dir: '/nowhere/test-cases/cases', createdAt: 0, capturedIn: chat, cases: [{ test: testCase, run: failedRun, batch: { id: 'batch', number: 3, dir: '/nowhere/test-batches/batch' } }] },
  {
    kind: 'download',
    id: 'dl',
    dir: '/nowhere/downloads/dl',
    createdAt: 0,
    file: 'invoice.png',
    mimeType: 'image/png',
    totalBytes: 2048,
    receivedBytes: 2048,
    state: 'completed',
    url: 'https://cdn.shop.test/invoice.png',
    page: { url: 'https://shop.test/orders', title: 'Orders' },
    byAgent: false
  },
  {
    kind: 'download',
    id: 'dl-broken',
    dir: '/nowhere/downloads/dl-broken',
    createdAt: 0,
    file: 'report.pdf',
    mimeType: 'application/pdf',
    totalBytes: 4096,
    receivedBytes: 100,
    state: 'interrupted',
    error: 'Network failed',
    url: 'https://cdn.shop.test/report.pdf',
    page: { url: '', title: '' },
    byAgent: true
  },
  {
    kind: 'artifact-ref',
    id: 'ref',
    dir: '/nowhere/artifact-refs/ref',
    createdAt: 0,
    capturedIn: chat,
    artifactId: 'doc',
    title: 'Test plan',
    type: 'document',
    path: '/repo/.renshi/artifacts/test-plan.md',
    comments: [{ id: 'k1', file: '', anchor: { type: 'text', quote: 'pay  twice', prefix: '', suffix: '' }, body: 'Why twice?', replies: [{ author: 'agent', body: 'Retries.' }] }]
  } as unknown as Attachable,
  {
    kind: 'artifact-ref',
    id: 'ref-file',
    dir: '/nowhere/artifact-refs/ref-file',
    createdAt: 0,
    artifactId: 'app',
    file: 'src/app.tsx',
    fileType: 'file',
    folder: 'Shop app',
    title: 'app.tsx',
    type: 'folder',
    path: '/repo/.renshi/artifacts/shop-app/src/app.tsx',
    comments: []
  },
  {
    kind: 'upload',
    id: 'up',
    dir: '/nowhere/uploads/up',
    createdAt: 0,
    sent: true,
    source: 'file',
    name: 'photo.png',
    file: 'photo.png',
    path: '/nowhere/uploads/up/photo.png',
    mimeType: 'image/png',
    size: 3000,
    image: { width: 640, height: 480 }
  },
  {
    kind: 'upload',
    id: 'up-text',
    dir: '/nowhere/uploads/up-text',
    createdAt: 0,
    source: 'text',
    name: 'Pasted text',
    file: 'pasted.txt',
    path: '/nowhere/uploads/up-text/pasted.txt',
    mimeType: 'text/plain',
    size: 900,
    lines: 30,
    chars: 900,
    excerpt: 'line one'
  },
  {
    kind: 'upload',
    id: 'up-big',
    dir: '/nowhere/uploads/up-big',
    createdAt: 0,
    source: 'folder',
    name: 'logs',
    path: '/Users/me/logs',
    mimeType: '',
    size: 900_000_000,
    files: 7000,
    problem: 'too-large'
  },
  { kind: 'upload-ref', id: 'part', dir: '/nowhere/upload-refs/part', createdAt: 0, capturedIn: chat, uploadId: 'up-big', folder: 'logs', file: 'today/app.log', type: 'file', path: '/nowhere/uploads/up-big/logs/today/app.log', size: 512 },
  { kind: 'file-ref', id: 'src', dir: '/nowhere/file-refs/src', createdAt: 0, path: '/repo/src/pay.ts', file: 'src/pay.ts', type: 'file', size: 1234 },
  {
    kind: 'file-ref',
    id: 'src-commented',
    dir: '/nowhere/file-refs/src-commented',
    createdAt: 0,
    sent: true,
    path: '/repo/src/refund.ts',
    file: 'src/refund.ts',
    type: 'file',
    size: 1234,
    comments: [
      { id: 'k2', anchor: { type: 'line', line: 4, end: 6, text: 'if (late) {\n  refund()\n}' }, body: 'Not after 30 days.\nAsk first.', replies: [{ id: 'r1', author: 'agent', body: 'Which days?', createdAt: 0 }] },
      { id: 'k3', anchor: { type: 'file' }, body: 'Add tests', replies: [] }
    ]
  },
  { kind: 'file-ref', id: 'src-dir', dir: '/nowhere/file-refs/src-dir', createdAt: 0, path: '/repo/src', file: 'src', type: 'dir', size: 0 },
  {
    kind: 'plugin-ref',
    id: 'sowhat',
    dir: '/nowhere/plugin-refs/sowhat',
    createdAt: 0,
    plugin: { id: 'sowhatssistant@workspace', name: 'sowhatssistant', marketplace: 'workspace', displayName: 'SoWhatSsistant', description: 'Votre assistant Odoo made by SoWhat!' }
  },
  {
    kind: 'app-item',
    id: 'issue',
    dir: '/nowhere/app-items/issue',
    createdAt: 0,
    app: { id: 'vqa/linear', name: 'Linear' },
    installation: { id: 'i1', name: 'Linear · Acme' },
    item: { title: 'Coupon is applied twice', key: 'ACM-142', kind: 'Issue', meta: 'In Review · High', text: 'Steps…\n', url: 'https://linear.app/acme/issue/ACM-142', path: '/issues/ACM-142' }
  },
  {
    kind: 'quote',
    id: 'reply',
    dir: '/nowhere/quotes/reply',
    createdAt: 0,
    capturedIn: chat,
    itemId: 'a1',
    source: 'agent',
    quote: 'The coupon is applied\nonce per order.',
    comment: 'Not when the cart is   reloaded'
  },
  {
    kind: 'clip',
    id: 'clip-text',
    dir: '/nowhere/clips/clip-text',
    createdAt: 0,
    capturedIn: chat,
    clip: 'selection',
    text: { value: 'Free shipping over $50.\nReturns within 30 days.', cut: true },
    pictures: [{ file: 'picture-1.png', width: 320, height: 200 }],
    browser: { id: 'b1' as BrowserId, name: 'Tidemail', identity: 'admin' },
    page: { title: 'Shipping', url: 'https://shop.test/help/shipping' }
  },
  {
    kind: 'clip',
    id: 'clip-image',
    dir: '/nowhere/clips/clip-image',
    createdAt: 0,
    clip: 'image',
    pictures: [{ file: 'picture-1.jpg', width: 800, height: 600 }],
    browser: { id: 'b2' as BrowserId, name: 'Private' },
    page: { title: '', url: 'https://shop.test/products/42' }
  }
]

/** Every kind the fixtures hold, in the union's order. */
export const FIXTURE_KINDS: AttachableKind[] = [...new Set(FIXTURES.map((a) => a.kind))]

/** One a newer Renshi saved, of a kind this version has not. */
export const FROM_NEWER = { kind: 'hologram', id: 'newer', dir: '/work/.renshi/holograms/newer', createdAt: 0, beam: 3 } as unknown as Attachable
