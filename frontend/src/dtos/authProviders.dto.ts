export type AuthProviderDto = {
  // The provider's URL slug, e.g. "google".
  id: string;
  name: string;
};

export type AuthProvidersResponseDto = {
  providers: AuthProviderDto[];
};
