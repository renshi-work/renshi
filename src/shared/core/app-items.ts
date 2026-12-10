/**
 * One of an app's items as it hands it to a chat or a notification carries it (see `AppItemData` in @renshi/app-sdk: the
 * shape installed apps build against). A core type: the composer, the apps and the notifications all speak it, and
 * none of them owns the others.
 */
import type { AppItemData } from '@renshi/app-sdk'

export type { AppItemData }

/** An app's item by name: "ACM-142 Coupon is applied twice". */
export const appItemTitle = (item: Pick<AppItemData, 'key' | 'title'>) => (item.key ? `${item.key} ${item.title}` : item.title)
