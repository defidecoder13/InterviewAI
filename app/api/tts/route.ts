import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  try {
    const { text } = (await request.json()) as { text: string };
    if (!text || !text.trim()) {
      return NextResponse.json({ error: "No text provided" }, { status: 400 });
    }

    const cleanText = text.replace(/<[^>]*>?/gm, "").trim();

    // 1. Try OpenAI Studio Neural TTS if API key is configured
    const openaiKey = process.env.OPENAI_API_KEY;
    if (openaiKey && openaiKey.startsWith("sk-")) {
      try {
        const res = await fetch("https://api.openai.com/v1/audio/speech", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${openaiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: "tts-1",
            input: cleanText,
            voice: "alloy", // Professional, natural, clear human voice
            response_format: "mp3",
            speed: 1.0,
          }),
        });
        if (res.ok) {
          const buffer = await res.arrayBuffer();
          return new NextResponse(buffer, {
            headers: {
              "Content-Type": "audio/mpeg",
              "Cache-Control": "no-cache",
            },
          });
        }
      } catch (err) {
        console.error("OpenAI TTS error:", err);
      }
    }

    // 2. Try ElevenLabs Neural TTS if configured
    const elevenKey = process.env.ELEVENLABS_API_KEY;
    if (elevenKey) {
      const voiceId = process.env.ELEVENLABS_VOICE_ID || "21m00Tcm4TlvDq8ikWAM"; // Rachel natural
      try {
        const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
          method: "POST",
          headers: {
            "xi-api-key": elevenKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            text: cleanText,
            model_id: "eleven_monolingual_v1",
            voice_settings: { stability: 0.65, similarity_boost: 0.75 },
          }),
        });
        if (res.ok) {
          const buffer = await res.arrayBuffer();
          return new NextResponse(buffer, {
            headers: {
              "Content-Type": "audio/mpeg",
              "Cache-Control": "no-cache",
            },
          });
        }
      } catch (err) {
        console.error("ElevenLabs TTS error:", err);
      }
    }

    // 3. High-Clarity Google Cloud Neural / Clear Speech fallback
    try {
      // Chunk up to 180 chars if very long to prevent query limit
      const chunk = cleanText.slice(0, 185);
      const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=en&q=${encodeURIComponent(chunk)}`;
      const res = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
          "Referer": "https://translate.google.com/",
        },
      });
      if (res.ok) {
        const buffer = await res.arrayBuffer();
        return new NextResponse(buffer, {
          headers: {
            "Content-Type": "audio/mpeg",
            "Cache-Control": "no-cache",
          },
        });
      }
    } catch (err) {
      console.error("Google cloud speech fallback error:", err);
    }

    return NextResponse.json({ fallback: "use_client_speech" }, { status: 200 });
  } catch (err) {
    console.error("TTS endpoint error:", err);
    return NextResponse.json({ error: "TTS failed" }, { status: 500 });
  }
}
