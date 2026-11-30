import { type Browser, chromium, type Page } from 'playwright';

// The browser a developer keeps open on the web app, without a window.

export type Opened = Awaited<ReturnType<typeof openBrowser>>;

export async function openBrowser(url: string) {
  const browser: Browser = await chromium.launch();
  const page: Page = await browser.newPage();
  // What the page throws and logs as an error, since it was last loaded.
  let errors: string[] = [];
  // The page's requests that failed or were answered with an error, since it was last loaded.
  let network: string[] = [];
  // What Vite's client in the page logs, `[vite] hot updated: …` and the like, with when.
  const vite: string[] = [];
  // How many times the page has loaded: a dev server's full reload is one more.
  let loads = 0;
  page.on('load', () => loads++);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(message.text());
    }
    if (message.text().startsWith('[vite]')) {
      vite.push(`${Date.now()} ${message.type()} ${message.text()}`);
    }
  });
  page.on('requestfailed', (request) => {
    network.push(`${request.method()} ${request.url()}: ${request.failure()?.errorText}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) {
      network.push(`${response.request().method()} ${response.url()}: ${response.status()}`);
    }
  });

  return {
    /** Loads the page afresh, and waits until it has asked the API for all it asks for. */
    async load() {
      errors = [];
      network = [];
      await page.goto(url, { waitUntil: 'networkidle' });
    },
    heading: () => page.locator('h1').first().textContent(),
    /** The text of each item of the list the page renders. */
    items: () => page.locator('li').allTextContents(),
    click: (name: string) => page.getByRole('button', { name }).click(),
    errors: () => errors,
    network: () => network,
    vite: () => vite,
    /** What the page renders, as HTML. */
    html: () => page.locator('body').innerHTML(),
    loads: () => loads,
    close: () => browser.close(),
  };
}
