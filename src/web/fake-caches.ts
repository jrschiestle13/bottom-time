// For tests: the browser's store for answers, which Node and jsdom don't have.

export function fakeCaches() {
  const stores = new Map<string, Map<string, Response>>();
  const pathOf = (request: Request | string) =>
    new URL(typeof request === "string" ? request : request.url, "https://log.example").pathname;
  const open = async (name: string) => {
    const store = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, store);
    return {
      match: async (request: Request | string) => store.get(pathOf(request))?.clone(),
      put: async (request: Request | string, response: Response) => {
        store.set(pathOf(request), response);
      },
      delete: async (request: Request | string) => store.delete(pathOf(request)),
      keys: async () => [...store.keys()].map((path) => new Request(`https://log.example${path}`)),
    };
  };
  return {
    open,
    match: async (request: Request | string, { cacheName }: { cacheName: string }) =>
      (await open(cacheName)).match(request),
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
}
