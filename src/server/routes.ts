/*
 * Astro Mail Obfuscation (SERVER)
 *
 * SPDX-FileCopyrightText: 2024-2026 Andreas Brunner
 * SPDX-License-Identifier: MIT
 */

/*
 * RESOLVED ROUTE MATCHING
 */

interface ResolvedRoute {
  readonly pattern: string;
  readonly isPrerendered: boolean;
  readonly origin: "internal" | "external" | "project";
}

export const assertOnDemandRoutePatternsMatchResolvedRoutes = (onDemandRoutePatterns: readonly string[] | undefined, resolvedRoutes: readonly ResolvedRoute[]): void => {
  // The option has no effect in a fully prerendered project.
  if (onDemandRoutePatterns === undefined || onDemandRoutePatterns.length === 0 || !hasNonInternalOnDemandRoute(resolvedRoutes)) {
    return;
  }

  const resolvedRoutePatterns = new Set(resolvedRoutes.map((resolvedRoute) => resolvedRoute.pattern));

  for (const routePattern of onDemandRoutePatterns) {
    if (!resolvedRoutePatterns.has(routePattern)) {
      throw new Error(`The "astro-mail-obfuscation" integration requires the route pattern ${JSON.stringify(routePattern)} in the "onDemandRoutePatterns" option to exactly match the pattern of a resolved Astro route.`);
    }
  }
};

const hasNonInternalOnDemandRoute = (resolvedRoutes: readonly ResolvedRoute[]): boolean =>
  // Astro's internal endpoints can be on-demand even when all project pages are prerendered.
  resolvedRoutes.some((resolvedRoute) => {
    const { isPrerendered, origin } = resolvedRoute;

    return origin !== "internal" && !isPrerendered;
  });

/*
 * ROUTE SELECTION
 */

export interface RouteRenderingState {
  readonly isPrerendered: boolean;
  readonly routePattern: string;
}

export const shouldObfuscateRoute = (onDemandRoutePatterns: ReadonlySet<string>, initialRoute: RouteRenderingState): boolean =>
  // Route restrictions preserve streaming.
  // Prerendered responses can always be buffered.
  // Select on-demand responses using only the route pattern seen on the first middleware invocation.
  initialRoute.isPrerendered || onDemandRoutePatterns.has(initialRoute.routePattern);
