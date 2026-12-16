import assert from 'node:assert/strict';
import { parseIsOld } from '../src/utils/commissionHelper';
assert.equal(parseIsOld({ isReturnProduct: true }), true);
assert.equal(parseIsOld({ isReturnProduct: false }), false);
assert.equal(parseIsOld({ isReturnProduct: null }), false);
assert.equal(parseIsOld({ IsOld: 1 }), true);
assert.equal(parseIsOld({ isOld: false, isReturnProduct: true }), false);
console.log('PASS parseIsOld handles isReturnProduct');
