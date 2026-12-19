// client/src/utils/personaNumber.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isOriginalPersona,
  resolvePersonaNumber,
  formatPersonaNumberBadge,
  formatPersonaNameWithNumber,
  formatMessageSenderWithNumber,
} from './personaNumber';

describe('personaNumber helpers', () => {
  it('hides numbers for all original personas and original-origin AI personas', () => {
    const oc1 = { name: '阿星', category: 'original', instanceNumber: 3, sameNameNumber: 3 };
    const oc2 = { name: '雾灯', roleMode: 'oc', instance_number: 5 };
    const aiOc = { name: '小雾', category: 'ai', aiOrigin: 'original', instanceNumber: 2 };
    const aiUnknown = { name: '未标注', category: 'ai', instanceNumber: 2 };

    assert.equal(isOriginalPersona(oc1), true);
    assert.equal(isOriginalPersona(oc2), true);
    assert.equal(isOriginalPersona(aiOc), true);
    assert.equal(isOriginalPersona(aiUnknown), true);

    assert.equal(resolvePersonaNumber(oc1), null);
    assert.equal(resolvePersonaNumber(oc2), null);
    assert.equal(resolvePersonaNumber(aiOc), null);
    assert.equal(resolvePersonaNumber(aiUnknown), null);

    assert.equal(formatPersonaNumberBadge(oc1), '');
    assert.equal(formatPersonaNameWithNumber(oc1), '阿星');
    assert.equal(formatPersonaNameWithNumber(aiOc), '小雾');
  });

  it('shows #N for non-original public personas and public-origin AI personas without duplication', () => {
    const pub = { name: '白昼', category: 'public', instanceNumber: 2 };
    const pubLegacy = { name: '清风', same_name_number: 7 };
    const aiPub = { name: '未明', category: 'ai', aiOrigin: 'public', instanceNumber: 1 };
    const alreadyNumbered = { name: '白昼 #2', category: 'public', instanceNumber: 2 };
    const zeroNum = { name: '零号', category: 'public', instanceNumber: 0 };

    assert.equal(isOriginalPersona(pub), false);
    assert.equal(isOriginalPersona(aiPub), false);

    assert.equal(resolvePersonaNumber(pub), 2);
    assert.equal(resolvePersonaNumber(pubLegacy), 7);
    assert.equal(resolvePersonaNumber(aiPub), 1);
    assert.equal(resolvePersonaNumber(zeroNum), null);

    assert.equal(formatPersonaNumberBadge(pub), '#2');
    assert.equal(formatPersonaNameWithNumber(pub), '白昼 #2');
    assert.equal(formatPersonaNameWithNumber(pubLegacy), '清风 #7');
    assert.equal(formatPersonaNameWithNumber(aiPub), '未明 #1');
    assert.equal(formatPersonaNameWithNumber(alreadyNumbered), '白昼 #2');
    assert.equal(formatPersonaNameWithNumber(zeroNum), '零号');
  });

  it('formats message senders using persona + metadata fallback safely', () => {
    assert.equal(
      formatMessageSenderWithNumber({
        persona: null,
        isAiReply: true,
        metadata: {
          isAiReply: true,
          aiPersonaName: '未明',
          personaAiOrigin: 'public',
          personaInstanceNumber: 4,
        },
      }),
      '未明 #4'
    );

    assert.equal(
      formatMessageSenderWithNumber({
        persona: { name: '星野', category: 'original', instanceNumber: 9 },
        metadata: { personaInstanceNumber: 9 },
      }),
      '星野'
    );
  });
});
