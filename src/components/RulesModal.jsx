import React, { useState } from 'react';

export default function RulesModal({ isOpen, onClose }) {
  const [lang, setLang] = useState('en');

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div
        className="comic-panel p-6 rounded-3xl flex flex-col gap-4 comic-glow-gold shadow-2xl box-border text-white"
        style={{ width: '480px', maxWidth: '100%' }}
      >
        <div className="flex justify-between items-center">
          <h2 className="text-xl font-black tracking-wide text-emerald-400">
            {lang === 'en' ? 'HOW TO PLAY' : 'あそびかた'}
          </h2>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setLang('en')}
              style={{
                fontWeight: '900',
                backgroundColor: lang === 'en' ? '#ffd21f' : '#18181b',
                color: lang === 'en' ? '#000000' : '#d4d4d8',
                fontFamily: 'inherit',
              }}
              className="px-3 py-1 rounded-xl border-2 border-black text-xs font-black cursor-pointer"
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLang('jp')}
              style={{
                fontWeight: '900',
                backgroundColor: lang === 'jp' ? '#8c52ff' : '#18181b',
                color: lang === 'jp' ? '#ffffff' : '#d4d4d8',
                fontFamily: 'inherit',
              }}
              className="px-3 py-1 rounded-xl border-2 border-black text-xs font-black cursor-pointer"
            >
              JP
            </button>
          </div>
        </div>

        <div className="border-t-4 border-zinc-800" />

        {lang === 'en' ? (
          <div className="flex flex-col gap-5 text-xs sm:text-sm font-bold text-zinc-200 text-left">
            <div>• <strong className="text-amber-300">Goal:</strong> Reach the target score first (default is 5 points).</div>
            <div>• <strong className="text-emerald-300">Join & Lobby:</strong> Enter your name, host or join with a 4-letter code, and pick packs in the lobby.</div>
            <div>• <strong className="text-purple-300">Submit Cards:</strong> Match the Green prompt with your Purple card(s) and submit.</div>
            <div>• <strong className="text-purple-300">Choosing Cards:</strong> There is no rule for what card you should pick. Just pick whatever card you think fits best!</div>
            <div>• <strong className="text-amber-300">Judge & Score:</strong> The Judge picks the winning card for +1 point.</div>
            <div>• <strong className="text-amber-300">Point:</strong> Feel free to check the translation, but don't rely on it!</div>
          </div>
        ) : (
          <div className="flex flex-col gap-5 text-xs sm:text-sm font-bold text-zinc-200 text-left">
            <div>• <strong className="text-amber-300">ゴール：</strong> 先に目標ポイント（基本は5点）をとった人の勝ち！</div>
            <div>• <strong className="text-emerald-300">入室・ロビー：</strong> 名前を入れて部屋を作るか（HOST　LOBBY）、4文字のコードで入室（JOIN ROOM）します。</div>
            <div>• <strong className="text-purple-300">カードを出す：</strong> 紫色のお題に合わせて、ゴールド色のカードを選んで出します。</div>
            <div>• <strong className="text-purple-300">カードを選ぶ：</strong> どのカードを選ぶべきかという決まりはありません。自分が一番ふさわしいと思うカードを選んでください！</div>
            <div>• <strong className="text-amber-300">審査と得点：</strong> 審査員（ジャッジ）が選んだカードに1ポイント入ります。</div>
            <div>• <strong className="text-amber-300">ポイント：</strong> 日本語訳を確認しちゃってもいいけど、できるだけ見ないで、グループの皆さんと協力しましょう！</div>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          style={{
            fontWeight: '900',
            backgroundColor: lang === 'en' ? '#ffd21f' : '#8c52ff',
            color: '#000000',
            fontFamily: 'inherit',
          }}
          className="mt-2 w-full py-2.5 rounded-2xl font-black text-sm uppercase tracking-wider border-4 border-black shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] cursor-pointer transition-transform active:scale-95"
        >
          {lang === 'en' ? "Got It! Let's Play" : 'わかった！はじめよう！'}
        </button>
      </div>
    </div>
  );
}