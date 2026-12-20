// Secrets the Transport Connector reads, set at deploy (scripts/deploy.sh); `wrangler types` only sees vars, so they're
// declared here. Optional: without it, journeys in the Netherlands simply show no train prices.
interface Env {
  /** NS's Reisinformatie API key (apiportal.ns.nl): train prices in the Netherlands. Sent in a header only. */
  NS_API_KEY?: string;
}
