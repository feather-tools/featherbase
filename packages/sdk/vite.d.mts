/** The names an app's page gets from the platform at run time. */
export declare const PLATFORM_MODULES: readonly string[]
/** The Vite plugin an app's build uses: the platform's modules left out, relative asset URLs. */
export declare function featherbasePackage(): { name: string; config: () => Record<string, unknown> }
