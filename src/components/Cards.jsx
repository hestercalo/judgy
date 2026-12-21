import React, { useState, useEffect } from 'react';

// Helper to isolate numbers (so Childos doesn't render Eastern Arabic numerals)
// and render underscore runs as a hand-inked blank bar aligned to the text baseline.
function renderFormattedText(text) {
  if (!text) return null;
  const parts = text.split(/(\d+|_{2,})/);
  return parts.map((part, index) => {
    if (!part) return null;

    if (/^\d+$/.test(part)) {
      return (
        <span
          key={index}
          style={{
            fontFamily: 'system-ui, -apple-system, sans-serif',
            WebkitTextStroke: '0px transparent',
            fontSize: 'inherit',
          }}
          className="inline-block px-1 text-black font-sans font-black"
        >
          {part}
        </span>
      );
    }

    if (/^_{2,}$/.test(part)) {
      const barWidthCh = Math.min(10, Math.max(3.6, part.length * 0.62));
      return (
        <span
          key={index}
          aria-label="blank"
          style={{
            display: 'inline-block',
            width: `${barWidthCh}ch`,
            verticalAlign: 'baseline',
            lineHeight: 1,
            margin: '0 0.02em',
            transform: 'translate(-0.14em, 0.16em)',
          }}
        >
          <svg
            viewBox="0 0 120 20"
            fill="none"
            className="w-full h-[0.34em] overflow-visible card-blank-svg block"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              d="M3 11C32 10 86 10.2 117 10.8"
              stroke="#000000"
              strokeWidth="5.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      );
    }

    return part;
  });
}

function JapaneseTranslationBadge({ jp, variant = 'response' }) {
  if (!jp) return null;

  const isPrompt = variant === 'prompt';
  const isShort = jp.trim().length <= 4;

  return (
    <div
      className="mt-3 mx-auto flex items-center justify-center font-sans"
      style={{
        maxWidth: isPrompt ? '94%' : '88%',
        padding: isShort ? '6px 16px' : '7px 14px',
        borderRadius: '12px',
        backgroundColor: '#141320',
        color: isPrompt ? '#ffffff' : '#ffd21f',
        WebkitTextFillColor: isPrompt ? '#ffffff' : '#ffd21f',
        border: '2px solid #000000',
        boxShadow: '2px 2px 0px #000000',
        fontSize: isShort ? '17px' : isPrompt ? '14px' : '13.5px',
        fontWeight: 800,
        lineHeight: 1.4,
        letterSpacing: '0.02em',
        textAlign: 'center',
        overflowWrap: 'anywhere',
      }}
    >
      {jp}
    </div>
  );
}

const cardTextOutlineStyle = `
  .green-card-text,
  .purple-card-text {
    color: #000000 !important;
    -webkit-text-fill-color: #000000 !important;
  }
  .card-blank-svg {
    filter:
      drop-shadow(0 0 1.5px #ffffff)
      drop-shadow(0 1px 0 #ffffff)
      drop-shadow(0 -1px 0 #ffffff);
  }
`;

export function GreenCard({ text, jp, isJudge }) {
  const [showJp, setShowJp] = useState(false);
  const bgPath = `${import.meta.env.BASE_URL}green-card-bg.png`;

  useEffect(() => {
    setShowJp(false);
  }, [text]);

  const toggleJp = (e) => {
    e.stopPropagation();
    setShowJp((prev) => !prev);
  };

  return (
    <div
      className="card relative flex flex-col justify-center items-center select-none shrink-0 rounded-3xl shadow-xl overflow-hidden p-6 pb-14 box-border"
      style={{
        width: '440px',
        minWidth: '440px',
        minHeight: '300px',
        height: 'auto',
        backgroundImage: `url("${bgPath}")`,
        backgroundSize: '100% 100%',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
        colorScheme: 'light',
      }}
    >
      <style>{cardTextOutlineStyle}</style>

      {/* Bottom-Right Judge-Only JP/EN Toggle Badge */}
      {isJudge && jp && (
        <div style={{ position: 'absolute', bottom: '10px', right: '10px' }} className="z-30 font-sans">
          <button
            type="button"
            onClick={toggleJp}
            className={`min-w-[4.5rem] min-h-[3.5rem] flex items-center justify-center text-2xl font-black px-5 py-2.5 rounded-full border-3 border-black shadow-lg transition-transform duration-150 active:scale-95 cursor-pointer ${
              showJp
                ? 'bg-purple-600 text-yellow-300 border-black'
                : 'bg-yellow-400 text-black hover:bg-yellow-300'
            }`}
            style={{
              fontFamily: "'Childos Arabic', system-ui, sans-serif",
              WebkitTextStroke: '0.75px #000',
            }}
          >
            {showJp ? 'EN' : 'JP'}
          </button>
        </div>
      )}

      {/* Center Topic Text & Judge JP Translation */}
      <div className="relative z-10 flex flex-col items-center justify-center py-3 px-6 text-center w-full">
        <span
          className="font-childos green-card-text font-black leading-tight tracking-tight break-words whitespace-normal w-full block"
          style={{ fontSize: '2.5rem', color: '#000000' }}
        >
          {renderFormattedText(text)}
        </span>

        {isJudge && showJp && jp && (
          <JapaneseTranslationBadge jp={jp} variant="prompt" />
        )}
      </div>
    </div>
  );
}

export function CardBack({ onClick, isSelected }) {
  const bgPath = `${import.meta.env.BASE_URL}cardback.png`;

  return (
    <div
      onClick={onClick}
      style={{
        backgroundImage: `url("${bgPath}")`,
        backgroundSize: '100% 100%',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
        width: '288px',
        minHeight: '208px',
        height: '208px',
        colorScheme: 'light',
      }}
      className={`cursor-pointer transition-transform duration-200 select-none rounded-2xl shrink-0 ${
        isSelected
          ? 'scale-105 filter drop-shadow-[0_0_20px_rgba(255,255,255,0.9)] drop-shadow-[0_0_8px_rgba(255,255,255,1)]'
          : 'hover:scale-105 shadow-lg'
      }`}
    />
  );
}

export function PurpleCard({ text, jp, selected, onClick, noHover = false }) {
  const [showJp, setShowJp] = useState(false);
  const bgPath = `${import.meta.env.BASE_URL}purple-card-bg.png`;

  const toggleJp = (e) => {
    e.stopPropagation();
    setShowJp((prev) => !prev);
  };

  return (
    <div
      onClick={onClick}
      style={{
        backgroundImage: `url("${bgPath}")`,
        backgroundSize: '100% 100%',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
        width: '340px',
        minHeight: '240px',
        height: 'auto',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'center',
        position: 'relative',
        colorScheme: 'light',
      }}
      className={`card cursor-pointer transition-transform duration-200 select-none shrink-0 p-6 pb-14 box-border outline-none focus:outline-none focus:ring-0 shadow-lg ${
        selected
          ? `filter drop-shadow-[0_0_22px_rgba(255,255,255,0.9)] drop-shadow-[0_0_8px_rgba(255,255,255,1)] z-20${noHover ? '' : ' scale-105'}`
          : noHover
            ? ''
            : 'hover:scale-105'
      }`}
    >
      <style>{cardTextOutlineStyle}</style>

      {/* Bottom-Right JP/EN Toggle Badge */}
      <div style={{ position: 'absolute', bottom: '10px', right: '10px' }} className="z-30 font-sans">
        {jp && (
          <button
            type="button"
            onClick={toggleJp}
            className={`min-w-[4.5rem] min-h-[3.5rem] flex items-center justify-center text-2xl font-black px-5 py-2.5 rounded-full border-3 border-black shadow-lg transition-transform duration-150 active:scale-95 ${
              showJp
                ? 'bg-purple-600 text-yellow-300 border-black'
                : 'bg-yellow-400 text-black hover:bg-yellow-300'
            }`}
            style={{
              fontFamily: "'Childos Arabic', system-ui, sans-serif",
              WebkitTextStroke: '0.75px #000',
            }}
          >
            {showJp ? 'EN' : 'JP'}
          </button>
        )}
      </div>

      {/* Center Text Area */}
      <div className="text-center px-4 z-10 w-full py-2">
        <span
          className="font-childos purple-card-text font-bold tracking-tight leading-snug break-words whitespace-normal block w-full"
          style={{ fontSize: '2rem' }}
        >
          {renderFormattedText(text)}
        </span>

        {showJp && jp && (
          <JapaneseTranslationBadge jp={jp} variant="response" />
        )}
      </div>
    </div>
  );
}