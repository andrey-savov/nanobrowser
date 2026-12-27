// Project repository and documentation links for NanobrowserPlus.

export const REPO_URL = 'https://github.com/andrey-savov/nanobrowser-plus';
export const UPSTREAM_REPO_URL = 'https://github.com/nanobrowser/nanobrowser';

/** A link to the NanobrowserPlus repository or its README documentation. */
export const websiteUrl = (path: '/' | '/docs') => (path === '/docs' ? `${REPO_URL}#readme` : REPO_URL);
