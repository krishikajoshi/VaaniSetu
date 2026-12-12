export function requestTimings() {
  const timings = new Map<string, number>();
  return {
    async measure<T>(name: string, work: () => Promise<T>) {
      const start = performance.now();
      try { return await work(); }
      finally { timings.set(name, performance.now() - start); }
    },
    response(response: Response) {
      if (timings.size) response.headers.set("Server-Timing",
        Array.from(timings, ([name, duration]) => `${name};dur=${duration.toFixed(2)}`).join(", "));
      return response;
    },
  };
}
