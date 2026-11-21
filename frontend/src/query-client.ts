// One QueryClient for the whole app; the provider in app/_layout.tsx uses
// this instance. Import it for cache calls outside components, for example
// queryClient.invalidateQueries or setQueryData in websocket or push
// handlers; inside components useQueryClient() returns this same instance.
import { QueryClient } from "@tanstack/react-query";

// Don't retry client errors (e.g. 402 "Pro required", 404): they won't change on retry.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: (count, err: any) => !(err?.status >= 400 && err?.status < 500) && count < 3 },
  },
});
