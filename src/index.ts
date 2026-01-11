// import { WorkerEntrypoint } from "cloudflare:workers";

const CODE_VERSION = "v1.0.23"; // 코드 로직 변경 시 캐시 무효화를 위한 버전

interface CachedResource {
    etag: string;
    base64: string;
}

let CACHED_FONT: CachedResource | null = null;
let CACHED_IMG: CachedResource | null = null;

interface Env {
    MY_BUCKET: R2Bucket;
    R2_PUBLIC_DOMAIN: string;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
    let binary = '';
    const bytes = new Uint8Array(buffer);
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
}

async function getResource(ctx: ExecutionContext, cacheKeyUrl: string, fetcher: () => Promise<R2ObjectBody | null>): Promise<string | null> {
    // const cache:Cache = caches.open('custom:cache');
    const cache = await caches.open('custom:cache');

    // A. Cache API 확인
    const cachedResponse = await cache.match(cacheKeyUrl);
    if (cachedResponse) {
        console.log(`Cache Hit: ${cacheKeyUrl}`);
        return await cachedResponse.text(); // 캐시된 Base64 문자열 반환
    }

    // B. Cache Miss -> R2 Fetch 실행
    console.log(`Cache Miss (R2 Fetch): ${cacheKeyUrl}`);
    const r2Object = await fetcher();

    if (!r2Object) return null;

    // C. Base64 인코딩
    const base64 = arrayBufferToBase64(await r2Object.arrayBuffer());

    // D. Cache API에 저장 (비동기로 처리하여 응답 속도 저하 방지)
    // Cache-Control: s-maxage로 CDN 캐시 시간 설정 (예: 1주일)
    const responseToCache = new Response(base64, {
        headers: { "Cache-Control": "public, s-maxage=604800" }
    });

    // waitUntil을 써야 응답 반환 후에도 백그라운드에서 캐싱 저장이 완료됨
    ctx.waitUntil(cache.put(cacheKeyUrl, responseToCache));

    return base64;
}

async function getR2ResourceWithAutoUpdate(
    ctx: ExecutionContext,
    env: Env,
    key: string,
    currentCache: CachedResource | null
): Promise<CachedResource | null> {
    // R2 HEAD 요청으로 최신 ETag(버전) 확인
    const head = await env.MY_BUCKET.head(key);
    if (!head) return null;

    const latestEtag = head.httpEtag;

    // 메모리 캐시가 있고 ETag가 일치하면 재사용
    if (currentCache && currentCache.etag === latestEtag) {
        return currentCache;
    }

    // 캐시 키에 ETag를 포함하여 Cache API 조회 혹은 R2 Fetch
    // CODE_VERSION을 함께 사용하여 코드 변경 시에도 무효화 가능하게 함
    const cacheKeyUrl = `http://internal-cache/${key}?v=${latestEtag}&cv=${CODE_VERSION}`;
    const base64 = await getResource(ctx, cacheKeyUrl, () => env.MY_BUCKET.get(key));

    if (!base64) return null;

    return { etag: latestEtag, base64 };
}

export default {
    async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
        const url = new URL(request.url);
        const name = url.searchParams.get("n") || "캐릭터 이름";
        const faction = url.searchParams.get("f") || "소속 이름";

        // 현재는 CDN으로 폰트 사용
        /*CACHED_FONT = await getR2ResourceWithAutoUpdate(
            ctx,
            env,
            "custom_font.woff2",
            CACHED_FONT
        );*/

        CACHED_IMG = await getR2ResourceWithAutoUpdate(
            ctx,
            env,
            "frame_bg.webp",
            CACHED_IMG
        );

        if (/*!CACHED_FONT ||*/ !CACHED_IMG) {
            return new Response("Error loading resources", { status: 500 });
        }
        
        const svgString = `
      <svg width="1216" height="832" viewBox="0 0 1216 832" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <style>
            <!--@font-face {
              font-family: 'CustomFont';
              src: url('data:font/woff2;charset=utf-8;base64,\${CACHED_FONT.base64}') format('woff2');
            }-->
            @import url('https://fonts.googleapis.com/css2?family=Nanum+Myeongjo:wght@800&amp;family=Noto+Color+Emoji&amp;display=swap');
            
            .default {
                dominant-baseline: middle;
                text-anchor: start; 
                font-family: "Nanum Myeongjo", serif;
                font-weight: bold;
                font-size: 32px;
                fill: #333333;
                letter-spacing: 2px;
            }
          </style>
        </defs>
        
        <image href="data:image/webp;base64,${CACHED_IMG.base64}" width="1216" height="832"/>
        
        <rect x="6" y="646" width="1160" height="168" rx="6" ry="6" fill="#e0e0e0"/> 
        <rect x="6" y="646" width="1156" height="164" rx="6" ry="6" fill="#706068"/> 
        <rect x="10" y="650" width="1152" height="160" rx="4" ry="4" fill="#ffffff"/> 
        <rect x="14" y="654" width="1144" height="152" rx="2" ry="2" fill="#ffffff" stroke="#292f33" stroke-width="4"/>
        <rect x="14" y="654" width="20" height="4" fill="#d04040"/>
        <rect x="14" y="654" width="4" height="20" fill="#d04040"/>
        <rect x="1138" y="802" width="20" height="4" fill="#d04040"/>
        <rect x="1154" y="786" width="4" height="20" fill="#d04040"/>
    
        <path d="M1100 780 L1120 780 L1110 795 Z" fill="#d04040" stroke="#8b0000" stroke-width="2">
            <animateTransform 
            attributeName="transform" 
            type="translate" 
            values="0 0; 0 5; 0 0" 
            dur="1s" 
            repeatCount="indefinite" />
        </path>

        <text x="50" y="710" class="default">
            야생의 <tspan fill="#000000">${escapeXml(name)}</tspan>은(는) 파이어볼을 사용했다!
        </text>

        <text x="50" y="770" class="default">
            효과가 <tspan fill="#8c1e4d">굉장했다</tspan>!
        </text>
        <!--<text x="18%" y="55%" class="default">
          「${escapeXml(faction)}」
        </text>
        
        <text x="18%" y="65%" class="default">
          ${escapeXml(name)}
        </text>-->
      </svg>
    `;

        // 응답 반환 (MIME 타입 중요)
        return new Response(svgString, {
            headers: {
                "Content-Type": "image/svg+xml",
                "Cache-Control": "public, max-age=3600" // 캐싱 설정
            },
        });
    },
};

// XML 특수문자 이스케이프 처리 (보안 및 에러 방지)
function escapeXml(unsafe: string): string {
    return unsafe.replace(/[<>&'"]/g, (c) => {
        switch (c) {
            case '<': return '&lt;';
            case '>': return '&gt;';
            case '&': return '&amp;';
            case '\'': return '&apos;';
            case '"': return '&quot;';
            default: return c;
        }
    });
}