import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noteRef, toggleMark } from '../../notebook.js';

test('한 판의 타일 26장을 구분하고 새 타일이 끼어들어도 같은 타일을 가리킨다', () => {
  const ids=['b','w'].flatMap(c=>[
    ...Array.from({length:12},(_,i)=>c+'_tile_'+i),c+'_joker'
  ]);
  const refs=ids.map(noteRef);
  assert.equal(new Set(refs).size,26);
  const hand=['w_tile_4','b_tile_10','w_joker'];
  const selected=noteRef(hand[1]);
  hand.splice(1,0,'b_tile_8');
  assert.equal(hand.map(noteRef).indexOf(selected),2);
});

test('후보를 제외로 옮기거나 다시 눌러 해제해도 다른 숫자와 단서가 유지된다', () => {
  const memo={maybe:[],no:[],text:'친구가 11을 불렀어요'};
  toggleMark(memo,'maybe','조커');
  toggleMark(memo,'maybe','11');
  toggleMark(memo,'no','11');
  assert.deepEqual(memo.maybe,['조커']);
  assert.deepEqual(memo.no,['11']);
  toggleMark(memo,'no','11');
  assert.deepEqual(memo,{maybe:['조커'],no:[],text:'친구가 11을 불렀어요'});
  toggleMark(memo,'no','0');
  toggleMark(memo,'maybe','0');
  assert.deepEqual(memo.no,[]);
  assert.deepEqual(memo.maybe,['조커','0']);
});
