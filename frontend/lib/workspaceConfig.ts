export type FeatureCatalogItem = {
  id: string;
  label: string;
  href: string;
  description?: string;
  icon?: string;
};

export type CustomFeature = {
  id: string;
  label: string;
  href: string;
  description?: string;
  icon?: string;
  enabled?: boolean;
};

export type WorkspaceConfig = {
  workspace_name: string;
  welcome_note: string;
  features: Record<string, boolean>;
  custom_features: CustomFeature[];
  feature_catalog: FeatureCatalogItem[];
};

export const FEATURE_HREF: Record<string, string> = {
  updates: '/app',
  assistant: '/assistant',
  cowork: '/cowork',
  docs: '/docs',
  sheet: '/sheet',
  research: '/research',
  archive: '/archive',
  atlas: '/atlas',
  studio: '/studio',
  admin: '/admin',
};

export const DEFAULT_WORKSPACE_CONFIG: WorkspaceConfig = {
  workspace_name: 'Samhita',
  welcome_note: '',
  features: Object.fromEntries(Object.keys(FEATURE_HREF).map((k) => [k, true])),
  custom_features: [],
  feature_catalog: Object.entries(FEATURE_HREF).map(([id, href]) => ({ id, href, label: id })),
};

export function featureEnabled(cfg: WorkspaceConfig | undefined, featureId: string): boolean {
  if (!cfg) return true;
  if (featureId === 'admin') return cfg.features.admin !== false;
  return cfg.features[featureId] !== false;
}

export function hrefEnabled(cfg: WorkspaceConfig | undefined, href: string): boolean {
  if (!cfg) return true;
  const entry = Object.entries(FEATURE_HREF).find(([, h]) => h === href);
  if (entry) return featureEnabled(cfg, entry[0]);
  return true;
}

export function featureForPath(pathname: string | null | undefined): string | null {
  if (!pathname) return null;
  for (const [id, href] of Object.entries(FEATURE_HREF)) {
    if (id === 'updates') {
      if (pathname === '/app' || pathname === '/updates') return id;
    } else if (pathname === href || pathname.startsWith(href + '/')) {
      return id;
    }
  }
  return null;
}
