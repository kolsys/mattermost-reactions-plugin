// What the plugin uses from the Mattermost web app. The libraries come from the web app's globals
// (see build.mjs), so only the parts used here are declared.

declare module 'react-redux' {
    export function useSelector<T>(selector: (state: any) => T): T;
}

declare module 'react-dom' {
    import type {ReactNode, ReactPortal} from 'react';
    export function createPortal(children: ReactNode, container: Element): ReactPortal;
}

declare module 'react-router-dom' {
    import type {ComponentType} from 'react';
    export const Link: ComponentType<any>;
}

interface Window {
    basename?: string;
    registerPlugin(id: string, plugin: unknown): void;
    PostUtils: {
        formatText(text: string, options?: Record<string, unknown>): string;
        messageHtmlToComponent(html: string, options?: Record<string, unknown>): unknown;
    };
}
