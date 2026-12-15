package com.conyoung.island;

import android.speech.tts.TextToSpeech;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;

/**
 * 原生朗读插件：Android WebView 没有可用的 speechSynthesis，
 * 用系统 TextToSpeech 给「点读」和「自动朗读」提供真实的声音。
 * 只做一件事：把传进来的中文念出来，随时可停。
 */
@CapacitorPlugin(name = "NativeTts")
public class NativeTts extends Plugin {
    private TextToSpeech engine = null;
    private boolean ready = false;
    private boolean available = false;
    private String pendingText = null;
    private float pendingRate = 0.95f;
    private float pendingPitch = 1.05f;
    private int seq = 0;

    @Override
    public void load() {
        try {
            engine = new TextToSpeech(getContext(), status -> {
                if (status == TextToSpeech.SUCCESS && engine != null) {
                    int res = engine.setLanguage(Locale.SIMPLIFIED_CHINESE);
                    if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                        res = engine.setLanguage(Locale.CHINA);
                    }
                    available = res != TextToSpeech.LANG_MISSING_DATA && res != TextToSpeech.LANG_NOT_SUPPORTED;
                    ready = true;
                    if (available && pendingText != null) {
                        String text = pendingText;
                        pendingText = null;
                        speakNow(text, pendingRate, pendingPitch);
                    }
                } else {
                    available = false;
                    ready = true;
                    pendingText = null;
                }
            });
        } catch (Exception e) {
            available = false;
            ready = true;
        }
    }

    private void speakNow(String text, float rate, float pitch) {
        if (!ready || !available || engine == null) return;
        try {
            engine.setSpeechRate(Math.max(0.5f, Math.min(2.0f, rate)));
            engine.setPitch(Math.max(0.5f, Math.min(2.0f, pitch)));
            if (Build.VERSION.SDK_INT >= 21) {
                engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, "qgi-" + (++seq));
            } else {
                engine.speak(text, TextToSpeech.QUEUE_FLUSH, null);
            }
        } catch (Exception e) { /* 念不出来也不打断任何流程 */ }
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        Float rate = call.getFloat("rate", 0.95f);
        Float pitch = call.getFloat("pitch", 1.05f);
        if (text == null || text.trim().isEmpty()) {
            call.resolve();
            return;
        }
        if (!ready) {
            pendingText = text;
            pendingRate = rate;
            pendingPitch = pitch;
            call.resolve();
            return;
        }
        if (available) speakNow(text, rate, pitch);
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        pendingText = null;
        try { if (engine != null) engine.stop(); } catch (Exception e) {}
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("ready", ready);
        ret.put("available", available);
        call.resolve(ret);
    }

    @Override
    protected void handleOnDestroy() {
        try {
            if (engine != null) {
                engine.stop();
                engine.shutdown();
            }
        } catch (Exception e) {}
        engine = null;
        super.handleOnDestroy();
    }
}
