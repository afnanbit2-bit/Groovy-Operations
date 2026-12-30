// tools/testcopy/seed-mkt.mjs: invented marketing data (js/marketing.js: creators, dispatches, Paid PR, discount codes). Handles are made up.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { REPO } from './lib.mjs';

// scoring_config/current as the app saves it (mktSaveScoring: the config + updated_at + updated_by_user_id). The values are the app's OWN defaults, read
// from js/marketing.js (the MKT_DEFAULT_SCORING literal), so they cannot drift.
function defaultScoring() {
  const src = fs.readFileSync(path.join(REPO, 'js', 'marketing.js'), 'utf8');
  const i = src.indexOf('const MKT_DEFAULT_SCORING=');
  let depth = 0, j = src.indexOf('{', i);
  const start = j;
  for (; j < src.length; j++) { if (src[j] === '{') depth++; else if (src[j] === '}' && --depth === 0) break; }
  return vm.runInNewContext('(' + src.slice(start, j + 1) + ')');
}
export function buildMkt(h) {
  const { ms, dayStr } = h;
  const out = { creators: {}, creator_handles: {}, dispatches: {}, paid_pr_requests: {}, discount_codes: {}, marketing_settings: {}, scoring_config: {} };
  const rows = [
    ['cr1', 'Test Creator One', 'test_creator_one', 'Lahore', ['fashion', 'streetwear'], 52000, 12000, 900, 120, 'A', 'active'],
    ['cr2', 'Test Creator Two', 'test_creator_two', 'Karachi', ['lifestyle'], 24000, 5200, 380, 40, 'B', 'active'],
    ['cr3', 'Test Creator Three', 'test_creator_three', 'Islamabad', ['fashion'], 9500, 1800, 140, 12, 'C', 'active'],
    ['cr4', 'Test Creator Four', 'test_creator_four', 'Lahore', ['fitness'], 4200, 600, 40, 3, 'below_threshold', 'active'],
    ['cr5', 'Test Creator Five', 'test_creator_five', 'Faisalabad', ['comedy'], 31000, 7000, 520, 66, 'B', 'do_not_use'],
  ];
  rows.forEach(([id, name, handle, city, niche, followers, views, likes, comments, tier, status], i) => {
    out.creators[id] = { name, ig_handle: handle, tiktok_handle: '', niche, city, address: 'Test street ' + (i + 1), phone: '0300000' + String(2000 + i), top_size: 'M', bottom_size: 'M', waist_size: '32', status,
      follower_count: followers, avg_views: views, avg_likes: likes, avg_comments: comments, tier, tier_formula: tier, tier_is_override: false, tier_override_reason: '', data_source: 'manual',
      follower_count_updated_at: ms(-20), metrics_updated_at: ms(-20), api_fetched_at: null, updated_at: ms(-10), updated_by_user_id: 'tc-afnan', date_added: ms(-60), added_by_user_id: 'tc-afnan',
      lifetime_organic_dispatches: i < 3 ? 1 : 0, lifetime_paid_prs: i === 0 ? 1 : 0, lifetime_pkr_spent: i === 0 ? 45000 : 0, lifetime_content_delivered: i < 2 ? 1 : 0, lifetime_fulfillment_rate: null,
      lifetime_codes_issued: i === 0 ? 1 : 0, lifetime_code_redemptions: 0, lifetime_code_revenue_attributed: 0, first_dispatch_date: i < 3 ? dayStr(-30) : null, last_dispatch_date: i < 3 ? dayStr(-9) : null };
    out.creator_handles[handle] = { creator_id: id, created_at: ms(-60) };
  });
  const prod = (t, v, sku) => ({ product_id: 'p-' + sku, variant_id: 'v-' + sku, product_title: t, variant_title: 'M', sku });
  const disp = (id, creator, daysAgo, status, extra) => Object.assign({ creator_id: creator, type: 'organic', date_of_dispatch: dayStr(-daysAgo), collection_sent: 'Winter drop (test)', products: [prod('Night Orbit Hoodie', 'M', 'GH901-M')], status,
    link_to_post: '', status_updated_at: ms(-daysAgo + 1), shipped_at: ms(-daysAgo + 1), content_received_at: null, logged_by_user_id: 'tc-afnan', created_at: ms(-daysAgo), updated_at: ms(-daysAgo + 1), updated_by_user_id: 'tc-afnan',
    paid_pr_request_id: null, has_discount_code: false, discount_code_id: null, performance_captured_at: null, performance_views: null, performance_likes: null, performance_comments: null, performance_saves: null, performance_story_replies: null }, extra || {});
  out.dispatches['dp1'] = disp('dp1', 'cr1', 30, 'content_received', { link_to_post: 'https://example.com/post/1', content_received_at: ms(-24), performance_captured_at: ms(-17), performance_views: 14000, performance_likes: 1100, performance_comments: 90, performance_saves: 60, performance_story_replies: 4 });
  out.dispatches['dp2'] = disp('dp2', 'cr2', 14, 'shipped');
  out.dispatches['dp3'] = disp('dp3', 'cr3', 9, 'in_transit', { products: [prod('Harbour Jogger', 'M', 'GJ920-M')] });
  out.dispatches['dp4'] = disp('dp4', 'cr1', 3, 'confirmed', { shipped_at: null });
  const pr = (id, creator, amount, status, extra) => Object.assign({ creator_id: creator, deliverable: '1 reel + 3 stories (test)', proposed_amount_pkr: amount, timeline: 'Within 10 days', rationale: 'Invented request for the test copy.', requested_by_user_id: 'tc-mustafa', created_at: ms(-12), updated_at: ms(-11),
    updated_by_user_id: 'tc-mustafa', status, decided_by_user_id: null, decided_at: null, rejection_reason: '', dispatch_id: null, payment_status: 'unpaid', payment_method: '', payment_reference: '', payment_date: '' }, extra || {});
  out.paid_pr_requests['pr1'] = pr('pr1', 'cr1', 45000, 'approved', { decided_by_user_id: 'tc-afnan', decided_at: ms(-10), dispatch_id: 'dp1', payment_status: 'paid', payment_method: 'bank', payment_reference: 'TEST-REF-1', payment_date: dayStr(-9) });
  out.paid_pr_requests['pr2'] = pr('pr2', 'cr2', 30000, 'pending');
  out.paid_pr_requests['pr3'] = pr('pr3', 'cr3', 15000, 'rejected', { decided_by_user_id: 'tc-afnan', decided_at: ms(-6), rejection_reason: 'Too high for the tier (invented).' });
  out.discount_codes['dc1'] = { code: 'TESTCODE10', creator_id: 'cr1', dispatch_id: 'dp1', percent: 10, active: true, created_at: ms(-25), redemptions: 0, revenue: 0 };
  out.marketing_settings['niche_tags'] = { tags: ['fashion', 'streetwear', 'lifestyle', 'fitness', 'comedy'], updated_at: ms(-30) };
  out.scoring_config['current'] = Object.assign(defaultScoring(), { updated_at: ms(-30), updated_by_user_id: 'tc-uid-ammar' });
  return out;
}
