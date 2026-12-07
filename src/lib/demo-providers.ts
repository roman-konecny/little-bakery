export const demoProviderLabels = {
  google: "Google",
  seznam: "Seznam.cz",
  facebook: "Facebook",
} as const;

export type DemoProvider = keyof typeof demoProviderLabels;
export const demoProviders = Object.keys(demoProviderLabels) as DemoProvider[];
export const demoCredentialsId = "customer-demo";
