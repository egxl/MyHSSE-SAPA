interface PagesEnv {
  BACKEND: {
    fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  };
}

export async function onRequest(context: {
  request: Request;
  env: PagesEnv;
}): Promise<Response> {
  return context.env.BACKEND.fetch(context.request);
}
