// 값이나 일치한 행을 로그에 남기지 않는다. 예외로 허용하는 공개 키도 없다.
import {execFileSync} from 'node:child_process';
import {lstatSync, readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const patterns = [
  /AIza[\w-]{35}/,
  /(?:sk-[\w-]{20,}|sk_[\w]{24,}|hf_[\w]{24,}|gh[pousr]_[\w]{30,}|github_pat_[\w]{30,}|(?:AKIA|ASIA)[A-Z\d]{16})/,
  /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/,
  /(?:^|[^\w])(?:[\w-]+[_-])?(?:api[_-]?key|client[_-]?secret|access[_-]?token|private[_-]?key|auth[_-]?token|secret[_-]?key)["']?\s*[:=]\s*["'\x60]?[\w./+-]{12,}/im,
  /\bBearer\s+[\w.+/-]{18,}/i,
];
const privateFile = /(?:^|\/)(?:\.env(?:\..+)?|[^/]+\.(?:pem|p8|p12|pfx|key)|[^/]*(?:service-?account|firebase-adminsdk)[^/]*\.json)$/i;
export function flagged(file, bytes) {
  if (privateFile.test(file) && !/(?:^|\/)\.env\.example$/.test(file)) return true;
  const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf16le' : 'utf8';
  const text = bytes.toString(encoding);
  return patterns.some(p => p.test(text) || p.test(file));
}

const git = (args, input) => execFileSync('git',args,{input, maxBuffer:128*1024*1024, stdio:['pipe','pipe','pipe']});
export function check(staged) {
  const files = git(['ls-files','--stage','-z']).toString().split('\0').filter(Boolean).map(entry => {
    const tab = entry.indexOf('\t');
    const [mode, id, stage] = entry.slice(0,tab).split(' ');
    if (stage !== '0' || !['100644','100755'].includes(mode)) throw new Error('검사할 수 없는 항목');
    return {id,file:entry.slice(tab+1)};
  });
  const hits = new Set();
  if (staged && files.length) {
    // 작업 폴더를 수정한 뒤에도 커밋될 원본 전체를 검사한다.
    const blobs = git(['cat-file','--batch'],files.map(x => x.id+'\n').join(''));
    let pos = 0;
    for (const {id,file} of files) {
      const end = blobs.indexOf(10,pos);
      const [actual, type, size] = blobs.toString('ascii',pos,end).split(' ');
      pos = end+1;
      if (end < 0 || actual !== id || type !== 'blob' || !/^\d+$/.test(size) || pos+Number(size) >= blobs.length) throw new Error('불완전한 Git 데이터');
      if (flagged(file,blobs.subarray(pos,pos+Number(size)))) hits.add(file);
      pos += Number(size)+1;
    }
  } else {
    for (const {file} of files) {
      if (!lstatSync(file).isFile() || flagged(file,readFileSync(file))) hits.add(file);
    }
  }
  for (const file of hits) console.error('인증 정보 확인 필요 — ' + (patterns.some(p => p.test(file)) ? '파일명 숨김' : JSON.stringify(file)));
  if (!hits.size) console.log('인증 정보 패턴 검사 통과 (' + files.length + '개 파일)');
  return hits.size === 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (!check(process.argv.includes('--staged'))) process.exitCode = 1;
  } catch {
    console.error('저장소 전체를 검사할 수 없어 중단합니다.');
    process.exitCode = 2;
  }
}
