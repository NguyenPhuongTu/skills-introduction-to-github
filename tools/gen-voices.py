"""Tạo file giọng đọc mp3 từ danh sách việc (tools/voice-jobs.js) bằng giọng AI của Microsoft (thư viện edge-tts).
Chạy: node tools/voice-jobs.js > jobs.json && python tools/gen-voices.py jobs.json docs/voices
Bỏ qua file đã có; chạy lại để tạo nốt các file lỗi."""
import asyncio, json, os, sys
import edge_tts

PROXY = os.environ.get('HTTPS_PROXY') or os.environ.get('https_proxy')

async def one(job, out, sem, stats):
    path = os.path.join(out, job['file'])
    if os.path.exists(path) and os.path.getsize(path) > 500:
        stats['skip'] += 1
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    async with sem:
        for attempt in range(4):
            try:
                c = edge_tts.Communicate(job['say'], job['voice'], rate=job['rate'], proxy=PROXY)
                await c.save(path + '.part')
                if os.path.getsize(path + '.part') < 500:
                    raise RuntimeError('file rỗng')
                os.replace(path + '.part', path)
                stats['ok'] += 1
                return
            except Exception as e:  # thử lại sau một lúc
                err = e
                await asyncio.sleep(1.5 * (attempt + 1))
        stats['fail'] += 1
        print('LỖI', job['kind'], job['text'], err, file=sys.stderr)

async def main():
    jobs = json.load(open(sys.argv[1], encoding='utf-8'))
    out = sys.argv[2]
    sem = asyncio.Semaphore(int(os.environ.get('CONC', '8')))
    stats = {'ok': 0, 'skip': 0, 'fail': 0}
    await asyncio.gather(*(one(j, out, sem, stats) for j in jobs))
    print(stats)

asyncio.run(main())
