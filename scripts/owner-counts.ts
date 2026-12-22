// Input views have the names and columns of the SEC N-PORT data sets.
// One reporting fund series, one quarter-end portfolio. Amendments replace originals.
export const ownerCounts = `
WITH reports AS MATERIALIZED (
  SELECT accession_number, series_id
  FROM submission JOIN fund_reported_info USING (accession_number)
  WHERE report_date = $1::DATE AND sub_type IN ('NPORT-P', 'NPORT-P/A')
    AND regexp_full_match(series_id, 'S[0-9]+')
  QUALIFY row_number() OVER (
    PARTITION BY series_id ORDER BY filing_date DESC, sub_type DESC, accession_number DESC
  ) = 1
), positions AS MATERIALIZED (
  SELECT holding_id, series_id, issuer_cusip AS cusip
  FROM reports JOIN fund_reported_holding USING (accession_number)
  WHERE asset_cat = 'EC' AND unit = 'NS' AND payoff_profile = 'Long'
    AND balance > 0 AND investment_country = 'US'
    AND regexp_full_match(issuer_cusip, '[A-Z0-9]{9}') AND issuer_cusip <> '000000000'
), labels AS (
  SELECT cusip, series_id,
    replace(replace(upper(trim(identifier_ticker)), '/', '.'), '-', '.') AS symbol
  FROM positions JOIN identifiers USING (holding_id)
), mappings AS (
  SELECT cusip, min(symbol) AS symbol FROM labels
  WHERE regexp_full_match(symbol, '[A-Z]{1,6}([.][A-Z])?')
  GROUP BY cusip HAVING count(DISTINCT symbol) = 1 AND count(DISTINCT series_id) >= 2
), unique_symbols AS (
  SELECT * FROM mappings QUALIFY count(*) OVER (PARTITION BY symbol) = 1
)
SELECT symbol, count(DISTINCT series_id)::INT AS funds, (SELECT count(*)::INT FROM reports) AS coverage
FROM positions JOIN unique_symbols USING (cusip)
GROUP BY symbol ORDER BY symbol`;

export const tables = ["SUBMISSION", "FUND_REPORTED_INFO", "FUND_REPORTED_HOLDING", "IDENTIFIERS"];

// Filings in each archive cover several months. Use only the preceding calendar quarter end.
export function archives(files: string[]) {
  const available = new Set(files);
  return files.flatMap(file => {
    const m = /^SUBMISSION\/(year=(\d{4})\/quarter=([1-4])\/data\.parquet)$/.exec(file);
    if (!m || !tables.every(table => available.has(table + "/" + m[1]))) return [];
    const day = new Date(Date.UTC(Number(m[2]), (Number(m[3]) - 1) * 3, 0)).toISOString().slice(0, 10);
    return [{ day, path: m[1] }];
  }).sort((a, b) => b.day.localeCompare(a.day));
}
