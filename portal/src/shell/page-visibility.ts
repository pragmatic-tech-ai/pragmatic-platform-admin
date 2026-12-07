import { ServiceKey } from '@pragmatic-tech-ai/mural/runtime'
import type { IDisposable } from '@pragmatic-tech-ai/todl-runtime'

// Whether the browser page is hidden (a background tab, a minimised window), and when that changes. A seam so view
// models that poll from outside any page (the header's badge) stop while nobody can see them, and tests drive it.
export interface IPageVisibility
{
    readonly Hidden: boolean
    OnChange(handler: () => void): IDisposable
}

// Where a view model finds the page visibility: registered at the app root only to replace the browser's (tests);
// absent means DocumentVisibility.
export class PageVisibility
{
    public static readonly Key = new ServiceKey<IPageVisibility>('PageVisibility')

    private constructor()
    {
    }
}

// The browser document's visibility (`document.hidden`, the `visibilitychange` event). Outside a browser (no
// document) the page is never hidden and never changes.
export class DocumentVisibility implements IPageVisibility
{
    private static readonly ChangeEvent = 'visibilitychange'

    public get Hidden(): boolean
    {
        return typeof document !== 'undefined' && document.hidden
    }

    public OnChange(handler: () => void): IDisposable
    {
        if (typeof document === 'undefined')
        {
            return { dispose: () => undefined }
        }
        document.addEventListener(DocumentVisibility.ChangeEvent, handler)
        return { dispose: () => document.removeEventListener(DocumentVisibility.ChangeEvent, handler) }
    }
}
