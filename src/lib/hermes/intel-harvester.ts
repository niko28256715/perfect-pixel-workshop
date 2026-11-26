import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const SOURCES = [
  { name: "NAIC newsroom", url: "https://content.naic.org/rss.xml" },
  { name: "FCC news", url: "https://www.fcc.gov/news-events/rss.xml" },
] as const;

export interface IntelFeedItem {
  source: string;
  title: string;
  link: string;
  publishedAt: string | null;
}

export interface IntelHarvestResult {
  items: IntelFeedItem[];
  errors: string[];
  fetchedAt: string;
}

function decodeXmlText(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function tagText(xml: string, tag: string): string | null {
  const match = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i").exec(xml);
  return match ? decodeXmlText(match[1]) : null;
}

function parseFeed(source: string, xml: string): IntelFeedItem[] {
  return [...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)]
    .slice(0, 30)
    .map(([, item]) => ({
      source,
      title: tagText(item, "title") ?? "",
      link: tagText(item, "link") ?? "",
      publishedAt: tagText(item, "pubDate") ?? tagText(item, "published"),
    }))
    .filter((item) => item.title && item.link);
}

export const harvestRegulatoryIntel = createServerFn({ method: "POST" })
  .validator(z.void())
  .handler(async (): Promise<IntelHarvestResult> => {
    const items: IntelFeedItem[] = [];
    const errors: string[] = [];

    await Promise.all(
      SOURCES.map(async (source) => {
        try {
          const response = await fetch(source.url, {
            method: "GET",
            redirect: "error",
            signal: AbortSignal.timeout(10_000),
            headers: { accept: "application/rss+xml, application/xml, text/xml" },
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const contentType = response.headers.get("content-type") ?? "";
          if (!/xml|rss|text\/plain/i.test(contentType)) {
            throw new Error("The source did not return an XML feed.");
          }
          const feedItems = parseFeed(source.name, await response.text());
          items.push(...feedItems);
          if (feedItems.length === 0) errors.push(`${source.name}: no feed entries were found.`);
        } catch (error) {
          errors.push(
            `${source.name}: ${error instanceof Error ? error.message : "request failed"}`,
          );
        }
      }),
    );

    return { items, errors, fetchedAt: new Date().toISOString() };
  });
