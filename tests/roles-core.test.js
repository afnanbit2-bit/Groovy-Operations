/* js/roles-core.js: the role table and the pure questions asked of it (Roles, not names: step 2). Zero dependencies, nobody is named. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { suite } = require('./harness');
const R = require('../js/roles-core.js');
const SRC = fs.readFileSync(path.join(__dirname, '../js/roles-core.js'), 'utf8');
const J = JSON.stringify;

// The agreed table, typed a second time on purpose: a change of who may grant what must be made in two places.
const WANT = {
  own: 'owner|own', opm: 'operations_manager|own', mgr: 'manager_legacy|own', acl: 'accounts_lead|own', acc: 'accountant|own',
  hra: 'hr_approver|own,opm', ppr: 'payroll_preparer|own', pck: 'payroll_checker|own', pcl: 'payroll_clearer|own',
  qcm: 'qc_manager|own,opm', qcc: 'qc_checker|own,opm,qcm', pkg: 'packing|own,opm,qcm', stk: 'stock_receiver|own,opm',
  bnd: 'bundling_worker|own,opm', ctl: 'cutting_lead|own,opm', stl: 'stitching_lead|own,opm', str: 'store_manager|own,opm',
  ffl: 'fulfilment_lead|own,opm', ffo: 'fulfilment_operator|own,opm', csl: 'support_lead|own,opm', csa: 'support_agent|own,opm',
  fac: 'facilities_staff|own,opm', col: 'content_ops_lead|own', dsg: 'designer|own', ppv: 'printing_vendor|own',
  dnm: 'denim_partner|own', dna: 'denim_partner_accounts|own', dnr: 'denim_partner_restock|own', qat: 'qa_test|own',
  xpr: 'paid_pr_approver|own', xsc: 'scoring_admin|own'
};
const CLOSED = ['dnm', 'dna', 'dnr', 'qat'];

module.exports = function () {
  const s = suite('roles-core');

  s.section('the table');
  s.eq('every role, its id and who may grant it', J(R.ROL_TABLE.map(x => [x.code, x.id + '|' + x.grantedBy.join()])), J(Object.keys(WANT).map(c => [c, WANT[c]])));
  s.ok('codes are three lowercase letters, codes and ids are unique', R.ROL_TABLE.every(x => /^[a-z]{3}$/.test(x.code)) && new Set(R.ROL_TABLE.map(x => x.code)).size === R.ROL_TABLE.length && new Set(R.ROL_TABLE.map(x => x.id)).size === R.ROL_TABLE.length);
  s.ok('each row has exactly the agreed fields', R.ROL_TABLE.every(x => J(Object.keys(x)) === J(['id', 'code', 'label', 'kind', 'group', 'hint', 'one', 'grantedBy', 'grantable']) && x.label && ['seat', 'flag', 'partner', 'label'].includes(x.kind)));
  s.ok('each row has a known group, a short hint and a yes or no for one holder', R.ROL_TABLE.every(x => ['Management', 'Factory floor', 'Office', 'Partner'].includes(x.group) && x.hint.length > 5 && x.hint.length <= 60 && typeof x.one === 'boolean' && (x.kind === 'partner') === (x.group === 'Partner')));
  s.eq('the seats with one holder at a time', J(R.ROL_TABLE.filter(x => x.one).map(x => x.id)), J(['operations_manager', 'qc_manager', 'cutting_lead', 'store_manager', 'printing_vendor']));
  s.ok('a label says so in its hint', R.ROL_TABLE.every(x => (x.kind === 'label') === /label only/.test(x.hint)));
  s.eq('the roles that cannot be granted yet', J(R.ROL_TABLE.filter(x => !x.grantable).map(x => x.code)), J(CLOSED));
  s.eq('flags', J(R.ROL_TABLE.filter(x => x.kind === 'flag').map(x => x.code)), J(['xpr', 'xsc']));
  s.eq('partners', J(R.ROL_TABLE.filter(x => x.kind === 'partner').map(x => x.code)), J(['ppv', 'dnm', 'dna', 'dnr']));
  s.eq('labels', J(R.ROL_TABLE.filter(x => R.rolIsLabel(x.code)).map(x => x.code)), J(['bnd', 'fac']));
  s.ok('an Owner may grant every role, and only known roles grant', R.ROL_TABLE.every(x => x.grantedBy.includes('own') && x.grantedBy.every(c => R.rolByCode(c))));
  s.ok('table and conflicts are deep frozen', Object.isFrozen(R.ROL_TABLE) && R.ROL_TABLE.every(x => Object.isFrozen(x) && Object.isFrozen(x.grantedBy)) && Object.isFrozen(R.ROL_CONFLICTS) && R.ROL_CONFLICTS.every(Object.isFrozen));
  s.ok('look up by code and by id; anything else is null', R.rolByCode('qcm').id === 'qc_manager' && R.rolById('qc_manager').code === 'qcm' && [undefined, null, '', 'zzz', 'constructor', '__proto__', {}].every(v => R.rolByCode(v) === null && R.rolById(v) === null));

  s.section('rolCodes: claims in, clean codes out');
  s.eq('known codes only, once each, in table order', J(R.rolCodes({ r: ['qcc', 'zzz', 'own', 'qcc', 7, null] })), J(['own', 'qcc']));
  s.ok('anything damaged is no role and never throws', [undefined, null, 'own', 5, [], ['own'], {}, { r: 'own' }, { r: { 0: 'own' } }, { r: null }, { role: 'owner' }].every(v => J(R.rolCodes(v)) === '[]'));

  s.section('rolHas');
  s.ok('any one of the wanted codes', R.rolHas(['qcc'], 'qcm', 'qcc') && !R.rolHas(['qcc'], 'qcm'));
  s.ok('nothing wanted, or no list, is no', !R.rolHas(['own']) && !R.rolHas(undefined, 'own') && !R.rolHas('own', 'own') && !R.rolHas([], undefined));

  s.section('a label opens nothing');
  s.eq('it is dropped from a token that carries it', J(R.rolCodes({ r: ['bnd', 'qcc', 'fac'] })), J(['qcc']));
  s.ok('it is never held, not even beside a real role', ['bnd', 'fac'].every(c => !R.rolHas([c], c) && !R.rolHas([c, 'own'], c) && R.rolHas([c, 'own'], c, 'own')));
  s.ok('it grants nothing', R.ROL_TABLE.every(x => !x.grantedBy.some(R.rolIsLabel) && !R.rolCanGrant(['bnd', 'fac'], x.code)));
  s.ok('Owner and Operations Manager give it, never to themselves unless Owner', ['bnd', 'fac'].every(c => R.rolCanGrant(['own'], c, { self: true }) && R.rolCanGrant(['opm'], c) && !R.rolCanGrant(['opm'], c, { self: true }) && !R.rolCanGrant(['qcm'], c)));
  s.ok('an unknown code is not a label', !R.rolIsLabel('zzz') && !R.rolIsLabel(undefined) && !R.rolIsLabel('own'));

  s.section('rolCanGrant');
  s.ok('the Owner grants every open role, also to themselves', R.ROL_TABLE.every(x => R.rolCanGrant(['own'], x.code, { self: true }) === x.grantable && R.rolCanGrant(['own'], x.code) === x.grantable));
  const may = (codes) => R.ROL_TABLE.filter(x => R.rolCanGrant(codes, x.code, { self: false })).map(x => x.code).join();
  s.eq('the Operations Manager: floor and department roles and HR Approver only', may(['opm']), 'hra,qcm,qcc,pkg,stk,bnd,ctl,stl,str,ffl,ffo,csl,csa,fac');
  s.eq('the QC Manager: checkers and packing only', may(['qcm']), 'qcc,pkg');
  s.eq('nobody else grants anything', R.ROL_TABLE.map(x => x.code).filter(c => !['own', 'opm', 'qcm'].includes(c) && may([c]) !== '').join() || 'none', 'none');
  s.ok('nobody but an Owner grants to themselves', !R.rolCanGrant(['opm'], 'hra', { self: true }) && !R.rolCanGrant(['qcm'], 'qcc', { self: true }));
  s.ok('an unknown role, or no roles, is refused', !R.rolCanGrant(['own'], 'zzz') && !R.rolCanGrant([], 'qcc') && !R.rolCanGrant(null, 'qcc'));

  s.section('rolConflict');
  s.eq('preparer and checker clash, whatever else is held', J(R.rolConflict(['own', 'pck', 'ppr'])), J(['ppr', 'pck']));
  s.ok('no clash otherwise', R.rolConflict(['ppr', 'pcl']) === null && R.rolConflict([]) === null && R.rolConflict(undefined) === null);

  s.section('as a classic script');
  const names = [...SRC.matchAll(/^(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/gm)].map(m => m[1]);
  s.ok('every top-level name carries the prefix', names.length > 6 && names.every(n => /^_?(rol|ROL)/.test(n)), names.join());
  const ctx = vm.createContext({});
  vm.runInContext(SRC, ctx);
  s.eq('it runs with no module, document, window or session', vm.runInContext('rolCodes({r:["str"]}).join()', ctx), 'str');
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  s.ok('index.html loads it before js/auth.js', html.indexOf('src="/js/roles-core.js') > 0 && html.indexOf('src="/js/roles-core.js') < html.indexOf('src="/js/auth.js'));
  s.ok('no address appears in it', !/@[a-z]/i.test(SRC));
  return s;
};
