import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Home from "./page";

describe("Home page", () => {
  it("renders the app heading as the only h1", () => {
    const html = renderToStaticMarkup(<Home />);
    expect(html).toContain("<h1>Webdesigner CRM</h1>");
    expect(html.match(/<h1/g)).toHaveLength(1);
  });
});
