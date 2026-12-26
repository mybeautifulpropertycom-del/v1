import type { Metadata } from "next";
import {
  AgencyListingsPage,
  agencyListingsMetadata,
} from "@/components/agency-listings-page";
import "@/styles/discovery.css";
import "@/styles/discovery-results.css";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  const { slug } = await props.params;
  return agencyListingsMetadata(slug, await props.searchParams);
}

export default async function AgencyPage(props: PageProps) {
  const { slug } = await props.params;
  return <AgencyListingsPage slug={slug} query={await props.searchParams} />;
}
