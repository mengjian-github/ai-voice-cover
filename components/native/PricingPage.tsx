import { useId } from "react";
import type { Pricing } from "../../lib/content";
import { Container, Faq, inline } from "../Layout";
import { SiteHeader, SiteFooter } from "../site/SiteChrome";
import { uiStringsFor } from "../../lib/ui-strings";
import type { NativeRouteProps } from "./registry";
import { PricingGrid } from "../PricingCheckout";

export default function PricingPage({ config, content: c, route }: NativeRouteProps) {
  const u = uiStringsFor(config.language);
  const headingId = useId();
  const sections = c.sections ?? [];
  const faq = c.faq ?? [];

  return (
    <>
      <SiteHeader config={config} currentPath={route.path} />
      <main id="main">
        <Container className="pricing">
          <div className="doc-title">
            <h1>{c.h1}</h1>
            <p>{inline(c.heroText)}</p>
          </div>
          <PricingGrid content={c} headingId={headingId} config={config} />
          <section id="site-owner">
            <h2>{sections[1]?.title}</h2>
            <div>{sections[1]?.body}</div>
          </section>
          <Faq items={faq} />
        </Container>
      </main>
      <SiteFooter config={config} />
    </>
  );
}
