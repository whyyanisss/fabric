/**
 * Racine de l'application. Elle n'est pas forcément à la racine du site : GitHub Pages sert un projet sous
 * `/<dépôt>/`. Se déduit de l'adresse de la page (hub, ou `tools/<id>/…`).
 */
export const rootPath = (pathname: string): string =>
  pathname.replace(/tools\/[^/]+\/[^/]*$/, "").replace(/[^/]*$/, "");

export const appRoot = (): URL => new URL(rootPath(location.pathname), location.origin);
