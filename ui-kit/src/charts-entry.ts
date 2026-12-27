// Entry of the second script of the kit (kitcharts-[hash].js, vite.charts.config.ts): the recharts-based chart code, a global GRVYKitCharts.
// React is NOT bundled here: it is the one the kit script already holds (GRVYKit.__shared), so hooks and context work across the two scripts.
export { inner } from '@/screens/dashboard/charts-inner'
