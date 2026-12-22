/** The names a package's page gets from the platform at run time. */
export declare const PLATFORM_MODULES: readonly string[]
/** The Vite plugin a package's build uses: the platform's modules left out, relative asset URLs. */
export declare function featherbasePackage(): { name: string; config: () => Record<string, unknown> }
