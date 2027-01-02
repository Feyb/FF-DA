/** Throws after the last try, so the caller keeps its last good data. */
export async function fetchJson(url, { headers = {}, retries = 2 } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { accept: "application/json", ...headers },
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
      return await response.json();
    } catch (error) {
      if (attempt > retries) throw error;
      console.warn(`Try ${attempt} failed: ${error.message}`);
      await new Promise((done) => setTimeout(done, 500 * attempt));
    }
  }
}
