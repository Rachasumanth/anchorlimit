export type Asset = { symbol: string; name: string; mint: string; decimals: number; kind: 'stock' | 'spl'; /** Shown as a 'Thin market' tag. Set only where the market really is thin. */ thin?: boolean }

export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

// Curated list (see docs/CURATION.md). Stocks are xStocks tokenized equities and ETFs. The 'spl' rows are long-tail tokens kept because their
// measured instant-buy premium over the CoinGecko reference is meaningful; a round-3 search for steadier ones found none, so the list stays short.
// Every mint passed a Trigger V2 deposit check on Dec 11.
export const ASSETS: Asset[] = [
  { symbol: 'TSLAx', name: 'Tesla', mint: 'XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB', decimals: 8, kind: 'stock' },
  { symbol: 'NVDAx', name: 'NVIDIA', mint: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh', decimals: 8, kind: 'stock' },
  { symbol: 'SPYx', name: 'S&P 500 ETF', mint: 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W', decimals: 8, kind: 'stock' },
  { symbol: 'AAPLx', name: 'Apple', mint: 'XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp', decimals: 8, kind: 'stock' },
  { symbol: 'CRCLx', name: 'Circle', mint: 'XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1', decimals: 8, kind: 'stock' },
  { symbol: 'COINx', name: 'Coinbase', mint: 'Xs7ZdzSHLU9ftNJsii5fCeJhoRWSC32SQGzGQtePxNu', decimals: 8, kind: 'stock' },
  { symbol: 'QQQx', name: 'Nasdaq-100 ETF', mint: 'Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ', decimals: 8, kind: 'stock' },
  { symbol: 'GOOGLx', name: 'Alphabet', mint: 'XsCPL9dNWBMvFtTmwcCA5v3xWPSMEBCszbQdiLLq6aN', decimals: 8, kind: 'stock' },
  { symbol: 'AVGOx', name: 'Broadcom', mint: 'XsgSaSvNSqLTtFuyWPBhK9196Xb9Bbdyjj4fH3cPJGo', decimals: 8, kind: 'stock' },
  { symbol: 'CBUCKS', name: 'Cartoon Money', mint: 'DtcicPCKTKeAh7TDEzTym3hXeoHAoMiBdYJhMYxZpump', decimals: 6, kind: 'spl', thin: true },
  { symbol: 'YZY', name: 'YZY', mint: 'DrZ26cKJDksVRWib3DVVsjo9eeXccc7hKhDJviiYEEZY', decimals: 6, kind: 'spl' },
]

export const assetByMint = (mint: string) => ASSETS.find((a) => a.mint === mint)
