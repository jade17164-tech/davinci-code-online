// Git 이외의 설정으로 받은 Firebase 웹 식별값만 정적 배포본에 넣는다.
// 텍스트나 로그에 키 값을 출력하지 않는다.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdirSync, readFileSync, writeFileSync, existsSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {check, flagged} from './check-keys.mjs';

const publicWebKeyHash = 'c11bd24521beed54019ab046d397691193212456bd2bc8576d30ce6d8bd648ad';
const slot = 'const firebaseConfig = {\n';
export function makeIndex(source, key) {
  if (!/^AIza[\w-]{35}$/.test(key ?? '') ||
      createHash('sha256').update(key).digest('hex') !== publicWebKeyHash) {
    throw new Error('등록된 Firebase 웹 키만 사용할 수 있습니다.');
  }
  const html = source.replaceAll('\r\n','\n');
  if (html.split(slot).length !== 2 || /\bapiKey\s*:/.test(html)) throw new Error('Firebase 설정 위치를 확인하세요.');
  return html.replace(slot,slot+`  apiKey: ${JSON.stringify(key)},\n`);
}

export function publicAsset(file) {
  return /^(?:index\.html|[\w-]+\.(?:js|css|webmanifest)|(?:audio|icons|vendor)\/(?:[\w-]+\/)*[\w.-]+\.(?:mp3|png|glb|svg|js|txt))$/.test(file);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!check(false)) process.exit(1);
  const dest = '_site';
  if (existsSync(dest)) throw new Error('이전 배포 파일이 없는 새 작업 폴더에서 실행하세요.');
  const files = execFileSync('git',['ls-files','-z']).toString().split('\0').filter(publicAsset);
  if (!files.includes('index.html')) throw new Error('시작 파일 없음');
  const html = makeIndex(readFileSync('index.html','utf8'), process.env.FIREBASE_WEB_KEY);
  for (const file of files) {
    let content = readFileSync(file);
    if (flagged(file,content)) throw new Error('배포 파일에서 인증 정보를 발견했습니다.');
    if (file === 'index.html') content = html;
    const destPath = join(dest,file);
    mkdirSync(dirname(destPath),{recursive:true});
    writeFileSync(destPath,content,{flag:'wx'});
  }
  console.log('공개 파일 '+files.length+'개 준비 완료');
}
