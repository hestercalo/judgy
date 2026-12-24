import React, { useState, useEffect, useRef } from 'react';
import { GreenCard, PurpleCard, CardBack } from './components/Cards';
import JudgeDrawPad from './components/JudgeDrawPad';
import RulesModal from './components/RulesModal';
import { db } from './firebase';
import { ref, set, get, child, update, onValue, runTransaction, onDisconnect, remove } from 'firebase/database';
import { sound } from './utils/sound';
import { voice } from './utils/voice';

const SHEET_ID = '1ZMeRbwlUTBUHxoF1arWMCwHg-GfAB7jmJOh5mJlJnyA';
const HAND_SIZE = 9;
const CARD_CACHE_KEY = `judgy_card_cache_${SHEET_ID}`;
const JUDGE_ROW_WIDTH = 952; // GreenCard (440px) + gap (32px) + Judge panel (480px)
const JUDGE_PAD_HEIGHT = 430;
const SKETCHPAD_PALETTE = [
  '#000000', // Ink black
  '#ef4444', // Red
  '#f97316', // Orange
  '#ffd21f', // Judgy Gold
  '#16a34a', // Green
  '#2563eb', // Blue
  '#8c52ff', // Judgy Purple
  '#ec4899', // Hot Pink
];

const THEME = {
  gold: '#ffd21f',
  goldSoft: 'rgba(255, 210, 31, 0.16)',
  goldGlow: 'rgba(255, 210, 31, 0.85)',
  purple: '#8c52ff',
  purpleTranslucent: 'rgba(140, 82, 255, 0.88)',
  purpleSoft: 'rgba(140, 82, 255, 0.22)',
  green: '#16a34a',
  greenHover: '#22c55e',
  ink: '#000000',
  panelDark: '#141320',
  surfaceDark: '#1b192b',
  textLight: '#ffffff',
  textMuted: '#c4b5fd',
};

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected display error occurred.',
    };
  }

  componentDidCatch(error, info) {
    console.error('Judgy ErrorBoundary caught error:', error, info);
  }

  handleRecover = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen comic-bg text-white flex items-center justify-center p-6">
          <div
            className="comic-panel p-7 rounded-3xl flex flex-col items-center text-center gap-4 comic-glow-gold"
            style={{ width: '480px', maxWidth: '100%' }}
          >
            <h2
              className="text-2xl font-black tracking-wide drop-shadow-[2px_2px_0px_#000]"
              style={{ color: THEME.gold }}
            >
              DISPLAY GLITCH CAUGHT!
            </h2>
            <p className="text-zinc-200 text-xs sm:text-sm font-bold">
              A round transition hiccup happened, so we stopped the screen from going blank.
            </p>
            <ComicButton
              onClick={this.handleRecover}
              bg={THEME.purpleTranslucent}
              hoverBg={THEME.purple}
              color={THEME.gold}
              size="sm"
            >
              Recover Screen
            </ComicButton>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <JudgyGame />
    </ErrorBoundary>
  );
}

function JudgyGame() {
  const [greenCards, setGreenCards] = useState([]);
  const [purpleCards, setPurpleCards] = useState([]);
  const [availablePacks, setAvailablePacks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showRules, setShowRules] = useState(true);

  const [playerName, setPlayerName] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const [targetScore, setTargetScore] = useState(5);
  const [currentRoom, setCurrentRoom] = useState(null);
  const [roomData, setRoomData] = useState(null);
  const [joiningRoom, setJoiningRoom] = useState(false);
  const [totalPlayersCountAllTime, setTotalPlayersCountAllTime] = useState(null);
  const [isMuted, setIsMuted] = useState(false);

  const [playerHand, setPlayerHand] = useState([]);
  const [selectedCards, setSelectedCards] = useState([]);
  const [submittingWinner, setSubmittingWinner] = useState(false);
  const [activeJudgeBanner, setActiveJudgeBanner] = useState(null);
  const [promptCardSize, setPromptCardSize] = useState({ width: 360, height: 244 });

  const myPlayerKeyRef = useRef(null);
  const discPlayerRef = useRef(null);
  const discSubRef = useRef(null);
  const lastSeenBannerIdRef = useRef(null);
  const bannerTimerRef = useRef(null);
  const prevStatusRef = useRef(null);
  const promptCardRef = useRef(null);
  const lastSpokenRoundStartRef = useRef(null);

  const handleToggleMute = () => {
    sound.unlock();
    const nextMuted = !isMuted;
    sound.setMuted(nextMuted, true);
    setIsMuted(nextMuted);
    if (nextMuted) {
      voice.stop();
    } else {
      sound.cardTap();
    }
  };

  useEffect(() => {
    async function loadCards() {
      try {
        const greenRes = await fetch(`https://opensheet.elk.sh/${SHEET_ID}/GreenCards`);
        const greenData = await greenRes.json();
        const purpleRes = await fetch(`https://opensheet.elk.sh/${SHEET_ID}/PurpleCards`);
        const purpleData = await purpleRes.json();

        const cleanGreen = greenData
          .filter(row => row.text && row.text.toLowerCase() !== 'text')
          .map((row, idx) => ({
            id: row.id || `g_${idx}`,
            text: row.text,
            jp: row.jp || '',
            pick: Number(row.pick) || 1,
            pack: (row.pack || 'Classic').trim()
          }));

        const cleanPurple = purpleData
          .filter(row => row.text && row.text.toLowerCase() !== 'text')
          .map((row, idx) => ({
            id: row.id || `p_${idx}`,
            text: row.text,
            jp: row.jp || '',
            pack: (row.pack || 'Classic').trim()
          }));

        const packSet = new Set([
          ...cleanGreen.map(c => c.pack),
          ...cleanPurple.map(c => c.pack)
        ].filter(Boolean));

        const packsList = Array.from(packSet);
        setAvailablePacks(packsList);
        setGreenCards(cleanGreen);
        setPurpleCards(cleanPurple);

        try {
          localStorage.setItem(
            CARD_CACHE_KEY,
            JSON.stringify({
              greenCards: cleanGreen,
              purpleCards: cleanPurple,
              availablePacks: packsList
            })
          );
        } catch (storageErr) {
          console.warn("Could not cache cards to localStorage:", storageErr);
        }

        setLoading(false);
      } catch (error) {
        console.error("Failed to fetch cards, trying cache:", error);
        try {
          const cachedRaw = localStorage.getItem(CARD_CACHE_KEY);
          if (cachedRaw) {
            const cached = JSON.parse(cachedRaw);
            if (Array.isArray(cached.greenCards) && Array.isArray(cached.purpleCards)) {
              setGreenCards(cached.greenCards);
              setPurpleCards(cached.purpleCards);
              setAvailablePacks(Array.isArray(cached.availablePacks) ? cached.availablePacks : []);
            }
          }
        } catch (cacheErr) {
          console.error("Failed to read cached cards:", cacheErr);
        }
        setLoading(false);
      }
    }
    loadCards();
  }, []);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) {
        clearTimeout(bannerTimerRef.current);
      }
      voice.stop();
    };
  }, []);

  // Speak the topic card once when a round starts ('playing')
  useEffect(() => {
    const prompt = roomData?.currentGreen;
    if (!prompt?.text || roomData?.status !== 'playing') return;

    const roundStartKey = `${roomData.judgeBanner?.id || ''}_${prompt.id || prompt.text}_${roomData.judge || ''}`;
    if (lastSpokenRoundStartRef.current !== roundStartKey) {
      lastSpokenRoundStartRef.current = roundStartKey;
      if (!isMuted) {
        voice.speak(prompt.text);
      }
    }
  }, [roomData?.currentGreen, roomData?.status, roomData?.judge, roomData?.judgeBanner?.id, isMuted]);

  useEffect(() => {
    const statsRef = ref(db, 'stats/totalPlayers');
    const unsubscribe = onValue(statsRef, (snapshot) => {
      setTotalPlayersCountAllTime(snapshot.exists() ? snapshot.val() : 0);
    });
    return () => unsubscribe();
  }, []);

  // Stable Firebase onDisconnect cleanup tied to room + player key and connection state
  useEffect(() => {
    if (!currentRoom || !myPlayerKeyRef.current) return;
    const pKey = myPlayerKeyRef.current;
    const playerSlotRef = ref(db, `rooms/${currentRoom}/players/${pKey}`);
    const submissionSlotRef = ref(db, `rooms/${currentRoom}/submissions/${pKey}`);
    const connectedRef = ref(db, '.info/connected');

    const registerDisconnects = () => {
      if (discPlayerRef.current) {
        discPlayerRef.current.cancel().catch(() => {});
      }
      if (discSubRef.current) {
        discSubRef.current.cancel().catch(() => {});
      }
      const discPlayer = onDisconnect(playerSlotRef);
      const discSub = onDisconnect(submissionSlotRef);
      discPlayerRef.current = discPlayer;
      discSubRef.current = discSub;

      discPlayer.remove().catch(() => {});
      discSub.remove().catch(() => {});
    };

    registerDisconnects();

    const unsubConn = onValue(connectedRef, (snap) => {
      if (snap.val() === true) {
        registerDisconnects();
      }
    });

    return () => {
      unsubConn();
      if (discPlayerRef.current) {
        discPlayerRef.current.cancel().catch(() => {});
        discPlayerRef.current = null;
      }
      if (discSubRef.current) {
        discSubRef.current.cancel().catch(() => {});
        discSubRef.current = null;
      }
    };
  }, [currentRoom]);

  useEffect(() => {
    if (!currentRoom) return;

    const roomRef = ref(db, `rooms/${currentRoom}`);
    const unsubscribe = onValue(roomRef, async (snapshot) => {
      try {
        const data = snapshot.val();
        if (!data) {
          setRoomData(null);
          setCurrentRoom(null);
          return;
        }

        setRoomData(data);
        setSubmittingWinner(false);

        if (data.status !== 'playing') {
          setSelectedCards([]);
        }

        const playersObj = data.players || {};

        const amHost = Boolean(
          (myPlayerKeyRef.current && playersObj[myPlayerKeyRef.current]?.isHost) ||
          Object.values(playersObj).find(p => p.name === playerName)?.isHost
        );
        sound.syncRoleDefault(amHost);
        setIsMuted(sound.muted);

        const banner = data.judgeBanner;
        if (banner && banner.id && banner.id !== lastSeenBannerIdRef.current) {
          lastSeenBannerIdRef.current = banner.id;
          const resolvedJudgeName = banner.judgeName || playersObj[data.judge]?.name || 'Player';
          setActiveJudgeBanner({ id: banner.id, judgeName: resolvedJudgeName });
          sound.newJudge();
          if (bannerTimerRef.current) {
            clearTimeout(bannerTimerRef.current);
          }
          bannerTimerRef.current = setTimeout(() => {
            setActiveJudgeBanner(null);
          }, 3200);
        }

        if (prevStatusRef.current && prevStatusRef.current !== data.status) {
          if (data.status === 'judging') {
            sound.allSubmitted();
          } else if (data.status === 'round-result') {
            sound.roundWinner();
          } else if (data.status === 'game-over') {
            sound.gameOver();
          }
        }
        prevStatusRef.current = data.status;

        const myEntry =
          (myPlayerKeyRef.current && playersObj[myPlayerKeyRef.current]) ||
          Object.values(playersObj).find(p => p.name === playerName);

        if (myEntry?.initialHand && Array.isArray(myEntry.initialHand)) {
          setPlayerHand(myEntry.initialHand);
        }

        const playerKeys = Object.keys(playersObj);
        if (playerKeys.length === 0) return;

        const hostKey = playersObj[data.host] ? data.host : playerKeys[0];
        const amCoordinator = myPlayerKeyRef.current === hostKey;
        if (!amCoordinator) return;

        if (!playersObj[data.host] && playersObj[hostKey] && !playersObj[hostKey].isHost) {
          await update(ref(db, `rooms/${currentRoom}`), {
            host: hostKey,
            [`players/${hostKey}/isHost`]: true
          });
        }

        const submissionsObj = data.submissions || {};
        for (const subKey of Object.keys(submissionsObj)) {
          if (!playersObj[subKey]) {
            await remove(ref(db, `rooms/${currentRoom}/submissions/${subKey}`));
          }
        }

        if (data.status === 'playing' || data.status === 'judging') {
          if (!data.judge || !playersObj[data.judge]) {
            const eligibleJudges = playerKeys.filter(k => !playersObj[k]?.queuedNextRound);
            const nextJudge = (eligibleJudges.length > 0 ? eligibleJudges : playerKeys)[0];
            const nextJudgeName = playersObj[nextJudge]?.name || 'Player';
            const updates = {
              judge: nextJudge,
              drawing: null,
              judgeBanner: {
                id: `jb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                judgeName: nextJudgeName
              }
            };

            if (submissionsObj[nextJudge]) {
              await remove(ref(db, `rooms/${currentRoom}/submissions/${nextJudge}`));
            }
            await update(ref(db, `rooms/${currentRoom}`), updates);
            return;
          }

          const activePlayerKeys = playerKeys.filter(k => !playersObj[k]?.queuedNextRound);
          const activeNonJudgeCount = activePlayerKeys.filter(k => k !== data.judge).length;
          const validSubmissionsCount = Object.keys(submissionsObj).filter(
            k => k !== data.judge && playersObj[k] && !playersObj[k]?.queuedNextRound
          ).length;

          if (data.status === 'playing' && activeNonJudgeCount > 0 && validSubmissionsCount >= activeNonJudgeCount) {
            await update(ref(db, `rooms/${currentRoom}`), {
              status: 'judging',
              judgePick: null
            });
          }
        }
      } catch (err) {
        console.error("Room listener error:", err);
      }
    });

    return () => unsubscribe();
  }, [currentRoom, playerName]);

  useEffect(() => {
    const el = promptCardRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 120 && rect.height > 100) {
        setPromptCardSize({
          width: Math.round(rect.width),
          height: Math.max(220, Math.round(rect.height * 0.92)),
        });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [currentRoom, roomData?.status, roomData?.currentGreen?.id, roomData?.judge]);

  const handleLeaveRoom = async () => {
    voice.stop();
    lastSpokenRoundStartRef.current = null;
    const roomToLeave = currentRoom;
    const pKey = myPlayerKeyRef.current;

    if (discPlayerRef.current) {
      discPlayerRef.current.cancel().catch(() => {});
      discPlayerRef.current = null;
    }
    if (discSubRef.current) {
      discSubRef.current.cancel().catch(() => {});
      discSubRef.current = null;
    }

    myPlayerKeyRef.current = null;
    lastSeenBannerIdRef.current = null;
    prevStatusRef.current = null;
    setActiveJudgeBanner(null);
    setCurrentRoom(null);
    setRoomData(null);
    setPlayerHand([]);
    setSelectedCards([]);
    setSubmittingWinner(false);

    if (roomToLeave && pKey) {
      try {
        await remove(ref(db, `rooms/${roomToLeave}/submissions/${pKey}`));
        await remove(ref(db, `rooms/${roomToLeave}/players/${pKey}`));
      } catch (err) {
        console.error("Error leaving room:", err);
      }
    }
  };

  const generateRoomCode = () => {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  };

  const shuffleArray = (array) => {
    const arr = [...array];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr.map((card, index) => ({
      ...card,
      uniqueKey: `${card.id || 'card'}_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 7)}`
    }));
  };

  const drawFromSharedDeck = async (code, count) => {
    const deckRef = ref(db, `rooms/${code}/deck`);
    const discardRef = ref(db, `rooms/${code}/discardPile`);

    const discardSnap = await get(discardRef);
    let currentDiscard = discardSnap.exists() ? discardSnap.val() || [] : [];

    let drawnCards = [];
    let didReshuffleDiscard = false;

    await runTransaction(deckRef, (currentDeck) => {
      let pool = Array.isArray(currentDeck) ? [...currentDeck] : [];

      if (pool.length < count && currentDiscard.length > 0) {
        pool = [...pool, ...shuffleArray(currentDiscard)];
        didReshuffleDiscard = true;
      }

      drawnCards = pool.slice(0, count);
      return pool.slice(count);
    });

    if (didReshuffleDiscard) {
      await set(discardRef, []);
    }

    return drawnCards;
  };

  const drawNextGreenCard = async (code, previousGreenCard = null) => {
    const greenDeckRef = ref(db, `rooms/${code}/greenDeck`);
    const greenDiscardRef = ref(db, `rooms/${code}/greenDiscard`);

    const discardSnap = await get(greenDiscardRef);
    let currentDiscard = discardSnap.exists() ? discardSnap.val() || [] : [];
    if (previousGreenCard) {
      currentDiscard = [...currentDiscard, previousGreenCard];
    }

    let nextCard = null;
    let didReshuffleDiscard = false;

    await runTransaction(greenDeckRef, (currentDeck) => {
      let pool = Array.isArray(currentDeck) ? [...currentDeck] : [];

      if (pool.length === 0 && currentDiscard.length > 0) {
        pool = shuffleArray(currentDiscard);
        didReshuffleDiscard = true;
      }

      nextCard = pool[0] || null;
      return pool.slice(1);
    });

    if (didReshuffleDiscard) {
      await set(greenDiscardRef, []);
    } else if (previousGreenCard) {
      await set(greenDiscardRef, currentDiscard);
    }

    return nextCard;
  };

  const incrementTotalPlayers = () => {
    runTransaction(ref(db, 'stats/totalPlayers'), (current) => (Number(current) || 0) + 1).catch(() => {});
  };

  const getScoreKey = (name) => encodeURIComponent(name.trim().toLowerCase()).replace(/\./g, '%2E');

  const handleCreateRoom = async () => {
    sound.unlock();
    const cleanName = playerName.trim().slice(0, 12);
    if (!cleanName) {
      alert("Please enter your name first! 名前を入力してからロビーを作ってください！");
      return;
    }

    const clampedScore = Math.max(1, Math.min(15, Number(targetScore) || 5));
    const newCode = generateRoomCode();
    const playerKey = `p_${Date.now()}`;

    try {
      myPlayerKeyRef.current = playerKey;
      await set(ref(db, `rooms/${newCode}`), {
        host: playerKey,
        status: 'lobby',
        winningScore: clampedScore,
        drawingEnabled: true,
        drawing: null,
        selectedPacks: availablePacks.filter(pack => pack !== '小学校'),
        deck: [],
        discardPile: [],
        greenDeck: [],
        greenDiscard: [],
        judgePick: null,
        roundWinner: null,
        judgeBanner: null,
        scores: {
          [getScoreKey(cleanName)]: 0
        },
        hands: {},
        players: {
          [playerKey]: { name: cleanName, score: 0, isHost: true, hand: null }
        }
      });
      setPlayerName(cleanName);
      setTargetScore(clampedScore);
      setCurrentRoom(newCode);
      setPlayerHand([]);
      incrementTotalPlayers();
    } catch (err) {
      myPlayerKeyRef.current = null;
      console.error("Error creating room:", err);
    }
  };

  const handleJoinRoom = async () => {
    sound.unlock();
    if (joiningRoom) return;

    const cleanName = playerName.trim().slice(0, 12);
    if (!cleanName || !roomCode.trim()) {
      alert("Please enter your name and a room code! 名前とルームコードを入力してからロビーに入ってください！");
      return;
    }

    const formattedCode = roomCode.toUpperCase().trim();
    const dbRef = ref(db);
    setJoiningRoom(true);

    try {
      const snapshot = await get(child(dbRef, `rooms/${formattedCode}`));
      if (snapshot.exists()) {
        const roomVal = snapshot.val();
        const existingEntries = Object.entries(roomVal.players || {});
        const matchingEntry = existingEntries.find(
          ([, p]) => p.name?.toLowerCase() === cleanName.toLowerCase()
        );

        if (matchingEntry) {
          alert("That name is already taken in this room! Pick another name.");
          setJoiningRoom(false);
          return;
        }

        const playerKey = `p_${Date.now()}`;
        const midGame = roomVal.status !== 'lobby';
        const nameKey = getScoreKey(cleanName);
        const savedScore = Number(roomVal.scores?.[nameKey] ?? 0) || 0;
        const savedHand = roomVal.hands?.[nameKey];
        const hasSavedProgress = roomVal.scores?.[nameKey] !== undefined || (Array.isArray(savedHand) && savedHand.length > 0);

        let starterHand = null;
        if (midGame) {
          if (Array.isArray(savedHand) && savedHand.length > 0) {
            starterHand = savedHand;
          } else {
            let drawn = await drawFromSharedDeck(formattedCode, HAND_SIZE);
            if (drawn.length < HAND_SIZE) {
              const roomPacks = Array.isArray(roomVal.selectedPacks) && roomVal.selectedPacks.length > 0
                ? roomVal.selectedPacks
                : availablePacks;
              const fallbackPool = shuffleArray(purpleCards.filter(c => roomPacks.includes(c.pack)));
              drawn = [...drawn, ...fallbackPool.slice(0, HAND_SIZE - drawn.length)];
            }
            starterHand = drawn;
          }
        }

        myPlayerKeyRef.current = playerKey;

        await update(ref(db, `rooms/${formattedCode}/scores`), {
          [nameKey]: savedScore
        });

        if (midGame && starterHand) {
          await update(ref(db, `rooms/${formattedCode}/hands`), {
            [nameKey]: starterHand
          });
        }

        await set(ref(db, `rooms/${formattedCode}/players/${playerKey}`), {
          name: cleanName,
          score: savedScore,
          isHost: false,
          queuedNextRound: midGame ? !hasSavedProgress : false,
          hand: starterHand,
          initialHand: starterHand
        });

        setPlayerName(cleanName);
        setCurrentRoom(formattedCode);
        setPlayerHand(starterHand || []);
        setJoiningRoom(false);
        if (!hasSavedProgress) {
          incrementTotalPlayers();
        }
      } else {
        alert("Room not found! Check your code.");
        setJoiningRoom(false);
      }
    } catch (err) {
      myPlayerKeyRef.current = null;
      console.error("Error joining room:", err);
      setJoiningRoom(false);
    }
  };

  const handleTogglePack = async (packName) => {
    if (!currentRoom || !roomData) return;
    sound.cardTap();
    const currentSelected = Array.isArray(roomData.selectedPacks)
      ? roomData.selectedPacks
      : availablePacks;

    const isAlreadySelected = currentSelected.includes(packName);
    if (isAlreadySelected && currentSelected.length === 1) {
      return;
    }

    const updatedPacks = isAlreadySelected
      ? currentSelected.filter(p => p !== packName)
      : [...currentSelected, packName];

    await update(ref(db, `rooms/${currentRoom}`), {
      selectedPacks: updatedPacks
    });
  };

  const handleToggleDrawing = async () => {
    if (!currentRoom || !roomData) return;
    sound.cardTap();
    const nextEnabled = !(roomData.drawingEnabled ?? true);
    await update(ref(db, `rooms/${currentRoom}`), {
      drawingEnabled: nextEnabled,
      drawing: nextEnabled ? roomData.drawing || null : null
    });
  };

  const handleStartGame = async () => {
    voice.stop();
    lastSpokenRoundStartRef.current = null;

    const playerKeys = Object.keys(roomData.players || {});
    if (playerKeys.length < 3) {
      alert("You need at least 3 players in the lobby to start the game!");
      return;
    }

    const activePacks = Array.isArray(roomData.selectedPacks) && roomData.selectedPacks.length > 0
      ? roomData.selectedPacks
      : availablePacks;

    const filteredGreen = greenCards.filter(c => activePacks.includes(c.pack));
    const filteredPurple = purpleCards.filter(c => activePacks.includes(c.pack));

    const neededPurpleCards = playerKeys.length * HAND_SIZE;

    if (filteredGreen.length === 0) {
      alert("Selected packs have 0 Topic cards! Please enable another pack.");
      return;
    }
    if (filteredPurple.length < neededPurpleCards) {
      alert(`Not enough Response cards (${filteredPurple.length}) for ${playerKeys.length} players! Select more packs.`);
      return;
    }

    const shuffledGreen = shuffleArray(filteredGreen);
    const nextGreen = shuffledGreen[0];
    const remainingGreenDeck = shuffledGreen.slice(1);

    let shuffledPurple = shuffleArray(filteredPurple);
    const updatedPlayers = {};
    const resetScores = {};
    const initialHandsMap = {};

    playerKeys.forEach((key) => {
      const dealt = shuffledPurple.slice(0, HAND_SIZE);
      shuffledPurple = shuffledPurple.slice(HAND_SIZE);
      const pName = roomData.players[key].name;
      if (pName) {
        const nameKey = getScoreKey(pName);
        resetScores[nameKey] = 0;
        initialHandsMap[nameKey] = dealt;
      }
      updatedPlayers[key] = {
        ...roomData.players[key],
        score: 0,
        queuedNextRound: false,
        hand: dealt,
        initialHand: dealt
      };
    });

    const randomJudge = playerKeys[Math.floor(Math.random() * playerKeys.length)];
    const judgeName = updatedPlayers[randomJudge]?.name || 'Player';

    await update(ref(db, `rooms/${currentRoom}`), {
      status: 'playing',
      drawing: null,
      currentGreen: nextGreen,
      greenDeck: remainingGreenDeck,
      greenDiscard: [],
      deck: shuffledPurple,
      discardPile: [],
      scores: resetScores,
      hands: initialHandsMap,
      players: updatedPlayers,
      judge: randomJudge,
      submissions: null,
      judgePick: null,
      roundWinner: null,
      winner: null,
      judgeBanner: {
        id: `jb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        judgeName
      }
    });
  };

  const handleUpdateWinningScore = async (newScore) => {
    const scoreNum = Math.max(1, Math.min(15, Number(newScore) || 5));
    setTargetScore(scoreNum);
    if (currentRoom) {
      await update(ref(db, `rooms/${currentRoom}`), {
        winningScore: scoreNum
      });
    }
  };

  const handleCardClick = (card) => {
    sound.cardTap();
    const requiredPick = roomData.currentGreen?.pick || 1;
    const selectedIndex = selectedCards.findIndex(c => c.uniqueKey === card.uniqueKey);

    if (selectedIndex !== -1) {
      setSelectedCards(selectedCards.filter(c => c.uniqueKey !== card.uniqueKey));
    } else {
      if (selectedCards.length < requiredPick) {
        setSelectedCards([...selectedCards, card]);
      } else if (requiredPick === 1) {
        setSelectedCards([card]);
      }
    }
  };

  const handleSubmitCard = async () => {
    const requiredPick = roomData.currentGreen?.pick || 1;
    if (selectedCards.length !== requiredPick) {
      alert(`Please select exactly ${requiredPick} card${requiredPick > 1 ? 's' : ''}!`);
      return;
    }

    const playerKey =
      (myPlayerKeyRef.current && roomData.players?.[myPlayerKeyRef.current] ? myPlayerKeyRef.current : null) ||
      Object.keys(roomData.players || {}).find(k => roomData.players[k].name === playerName);

    if (!playerKey) return;

    await set(ref(db, `rooms/${currentRoom}/submissions/${playerKey}`), {
      cards: selectedCards.map(c => ({ text: c.text, jp: c.jp })),
      playerKey: playerKey
    });

    const submittedKeys = selectedCards.map(c => c.uniqueKey);
    const remainingHand = playerHand.filter(c => !submittedKeys.includes(c.uniqueKey));
    const replacementCards = await drawFromSharedDeck(currentRoom, selectedCards.length);
    const nextHand = [...remainingHand, ...replacementCards];

    await update(ref(db, `rooms/${currentRoom}/players/${playerKey}`), {
      hand: nextHand,
      initialHand: null
    });

    const resolvedName = roomData.players?.[playerKey]?.name || playerName;
    if (resolvedName) {
      await update(ref(db, `rooms/${currentRoom}/hands`), {
        [getScoreKey(resolvedName)]: nextHand
      });
    }

    setPlayerHand(nextHand);
    setSelectedCards([]);
    sound.submitCombo();

    const snapshot = await get(ref(db, `rooms/${currentRoom}`));
    const latestRoom = snapshot.val();
    if (latestRoom) {
      const playersMap = latestRoom.players || {};
      const activeNonJudgeCount = Object.keys(playersMap)
        .filter(k => k !== latestRoom.judge && !playersMap[k]?.queuedNextRound).length;
      const submissionsCount = Object.keys(latestRoom.submissions || {})
        .filter(k => k !== latestRoom.judge && playersMap[k] && !playersMap[k]?.queuedNextRound).length;

      if (submissionsCount >= activeNonJudgeCount) {
        await update(ref(db, `rooms/${currentRoom}`), {
          status: 'judging',
          judgePick: null
        });
      }
    }
  };

  const handleSelectWinner = async (playerKey) => {
    if (submittingWinner || !currentRoom) return;
    const currentPick = roomData?.judgePick || null;
    const nextKey = currentPick === playerKey ? null : playerKey;

    try {
      await update(ref(db, `rooms/${currentRoom}`), {
        judgePick: nextKey
      });
      sound.judgeHover();
    } catch (err) {
      console.error("Error syncing judge pick:", err);
    }
  };

  const handleConfirmWinner = async () => {
    const selectedWinnerKey = roomData?.judgePick || null;
    if (!selectedWinnerKey || submittingWinner || !currentRoom) return;

    const winnerKey = selectedWinnerKey;
    const winnerName = roomData.players?.[winnerKey]?.name || 'Player';
    const winningCards = roomData.submissions?.[winnerKey]?.cards || [];
    const gameGoal = roomData.winningScore || 5;

    setSubmittingWinner(true);

    try {
      let didAwardPoint = false;

      await runTransaction(ref(db, `rooms/${currentRoom}`), (currentRoomState) => {
        if (!currentRoomState || currentRoomState.status !== 'judging' || currentRoomState.roundWinner) {
          return currentRoomState;
        }

        const targetKey = currentRoomState.judgePick || winnerKey;
        const targetPlayer = currentRoomState.players?.[targetKey];
        if (!targetPlayer) {
          return currentRoomState;
        }

        const currentScore = Number(targetPlayer.score) || 0;
        const nextScore = currentScore + 1;
        const reachedGoal = nextScore >= gameGoal;
        didAwardPoint = true;

        currentRoomState.players[targetKey] = {
          ...targetPlayer,
          score: nextScore,
        };
        if (targetPlayer.name) {
          currentRoomState.scores = {
            ...(currentRoomState.scores || {}),
            [getScoreKey(targetPlayer.name)]: nextScore,
          };
        }
        currentRoomState.judgePick = null;

        if (reachedGoal) {
          currentRoomState.status = 'game-over';
          currentRoomState.winner = targetPlayer.name || winnerName;
          currentRoomState.roundWinner = null;
        } else {
          currentRoomState.status = 'round-result';
          currentRoomState.roundWinner = {
            playerKey: targetKey,
            playerName: targetPlayer.name || winnerName,
            cards: currentRoomState.submissions?.[targetKey]?.cards || winningCards,
            newScore: nextScore,
            isGameOver: false,
          };
        }

        return currentRoomState;
      });

      if (!didAwardPoint) {
        setSubmittingWinner(false);
      }
    } catch (err) {
      console.error("Error confirming winner:", err);
      setSubmittingWinner(false);
    }
  };

  const handleAdvanceFromRoundResult = async () => {
    if (!currentRoom || !roomData?.roundWinner) return;

    if (roomData.roundWinner.isGameOver) {
      await update(ref(db, `rooms/${currentRoom}`), {
        status: 'game-over',
        winner: roomData.roundWinner.playerName,
        roundWinner: null,
        submissions: null,
        judgePick: null
      });
      return;
    }

    const nextGreen = await drawNextGreenCard(currentRoom, roomData.currentGreen || null);
    const playersObj = roomData.players || {};
    const playerKeys = Object.keys(playersObj);
    if (playerKeys.length === 0) return;

    const activatedPlayers = {};
    for (const k of playerKeys) {
      if (playersObj[k]?.queuedNextRound) {
        activatedPlayers[k] = {
          ...playersObj[k],
          queuedNextRound: false,
          initialHand: null
        };
      }
    }
    if (Object.keys(activatedPlayers).length > 0) {
      await update(ref(db, `rooms/${currentRoom}/players`), activatedPlayers);
    }

    const currentJudgeIndex = playerKeys.indexOf(roomData.judge);
    const safeIndex = currentJudgeIndex >= 0 ? currentJudgeIndex : 0;
    const nextJudge = playerKeys[(safeIndex + 1) % playerKeys.length];
    const nextJudgeName = playersObj[nextJudge]?.name || 'Player';

    await update(ref(db, `rooms/${currentRoom}`), {
      status: 'playing',
      drawing: null,
      currentGreen: nextGreen,
      judge: nextJudge,
      submissions: null,
      judgePick: null,
      roundWinner: null,
      judgeBanner: {
        id: `jb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        judgeName: nextJudgeName
      }
    });
  };

  const renderDarkSoulsJudgeBanner = () => {
    if (!activeJudgeBanner) return null;
    return (
      <div
        key={activeJudgeBanner.id}
        className="fixed inset-x-0 top-1/2 -translate-y-1/2 z-50 pointer-events-none flex items-center justify-center"
        style={{ animation: 'dsJudgeFade 3.2s ease-in-out forwards' }}
      >
        <div
          className="w-screen py-6 px-4 text-center backdrop-blur-[2px]"
          style={{
            backgroundColor: THEME.purpleTranslucent,
            borderTop: `4px solid ${THEME.gold}`,
            borderBottom: `4px solid ${THEME.gold}`,
            boxShadow: '0 0 40px rgba(0, 0, 0, 0.85)'
          }}
        >
          <p
            className="text-[11px] sm:text-xs font-black uppercase tracking-[0.45em] mb-1 drop-shadow-[2px_2px_0px_#000]"
            style={{ color: THEME.gold }}
          >
            TURN BEGINS
          </p>
          <h2
            className="text-2xl sm:text-4xl font-black uppercase tracking-[0.22em] drop-shadow-[3px_3px_0px_#000]"
            style={{ color: THEME.gold }}
          >
            NEW JUDGE: {activeJudgeBanner.judgeName}
          </h2>
        </div>
      </div>
    );
  };

  const bannerStyleTag = (
    <style>{`
      button, input, select, textarea {
        font-family: inherit;
      }
      @keyframes dsJudgeFade {
        0% {
          opacity: 0;
          letter-spacing: 0.14em;
        }
        22% {
          opacity: 1;
          letter-spacing: 0.24em;
        }
        75% {
          opacity: 1;
          letter-spacing: 0.28em;
        }
        100% {
          opacity: 0;
          letter-spacing: 0.32em;
        }
      }
    `}</style>
  );

  if (loading) {
    return (
      <div className="min-h-screen comic-bg flex items-center justify-center p-6">
        {bannerStyleTag}
        <div
          className="comic-panel p-6 rounded-3xl flex flex-col items-center comic-glow-gold shadow-2xl box-border gap-5"
          style={{ width: '480px', maxWidth: '100%' }}
        >
          <div className="text-center w-full">
            <h2
              className="text-2xl font-black tracking-widest drop-shadow-[2px_2px_0px_#000]"
              style={{ color: THEME.gold }}
            >
              LOADING GAME
            </h2>
          </div>

          <div
            className="w-full rounded-2xl overflow-hidden"
            style={{
              backgroundColor: THEME.panelDark,
              border: `3px solid ${THEME.ink}`,
              boxShadow: `3px 3px 0px ${THEME.ink}`,
            }}
          >
            <img
              src={`${import.meta.env.BASE_URL}loading-screen.gif`}
              alt="Loading Judgy..."
              className="w-full h-auto block m-0 object-cover"
            />
          </div>

          <div
            className="text-center font-bold p-3.5 rounded-2xl w-full box-border text-sm animate-pulse"
            style={{
              backgroundColor: THEME.panelDark,
              color: THEME.gold,
              border: `3px solid ${THEME.ink}`,
              boxShadow: `3px 3px 0px ${THEME.ink}`,
            }}
          >
            Getting things ready...
          </div>
        </div>
      </div>
    );
  }

  // --- START / LOGIN SCREEN ---
  if (!currentRoom || !roomData) {
    return (
      <div className="min-h-screen w-full comic-bg text-white flex items-center justify-center p-4">
        {bannerStyleTag}
        <div
          className="comic-panel p-7 sm:p-9 rounded-3xl flex flex-col gap-5 comic-glow-gold shadow-2xl box-border overflow-hidden"
          style={{ width: '480px', maxWidth: '100%' }}
        >
          <div className="text-center">
            <h1
              className="text-5xl sm:text-6xl font-black tracking-tight mb-1.5 drop-shadow-[2px_2px_0px_#000]"
              style={{ color: THEME.gold }}
            >
              JUDGY
            </h1>
            <p className="text-zinc-300 font-bold text-xs sm:text-sm leading-relaxed">
              The game where only you can be the judge! Designed to be used for educational purposes only.
            </p>

            {totalPlayersCountAllTime !== null && (
              <div className="mt-3 flex justify-center">
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '4px 12px',
                    borderRadius: '9999px',
                    backgroundColor: THEME.panelDark,
                    color: THEME.gold,
                    border: `2px solid ${THEME.ink}`,
                    boxShadow: `2px 2px 0px ${THEME.ink}`,
                    fontSize: '11px',
                    fontWeight: 900,
                    letterSpacing: '0.03em',
                  }}
                >
                  {Number(totalPlayersCountAllTime).toLocaleString()} people have played Judgy!
                </span>
              </div>
            )}

            <RulesModal
              isOpen={!loading && showRules}
              onClose={() => setShowRules(false)}
            />
          </div>

          <div className="flex flex-col items-center gap-4 w-full min-w-0">
            <div className="w-full max-w-[330px] flex flex-col">
              <label
                htmlFor="judgy-player-name"
                style={{
                  display: 'block',
                  fontSize: '11px',
                  fontWeight: 900,
                  textTransform: 'uppercase',
                  letterSpacing: '0.09em',
                  color: THEME.gold,
                  marginBottom: '6px',
                  textAlign: 'left',
                }}
              >
                Your Name
              </label>
              <ComicInput
                id="judgy-player-name"
                type="text"
                placeholder="Steven J. Kuiya, Roxy Music, etc."
                maxLength={12}
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                accentColor={THEME.gold}
                autoComplete="off"
              />
            </div>

            <div className="flex justify-center w-full pt-1">
              <HostLobbyButton onClick={handleCreateRoom} />
            </div>

            <div className="relative flex py-1.5 items-center w-full">
              <div className="flex-grow border-t-4 border-zinc-800"></div>
              <span
                style={{
                  padding: '2px 10px',
                  margin: '0 10px',
                  borderRadius: '9999px',
                  backgroundColor: THEME.panelDark,
                  color: THEME.textMuted,
                  border: `2px solid ${THEME.ink}`,
                  fontSize: '10px',
                  fontWeight: 900,
                  textTransform: 'uppercase',
                  letterSpacing: '0.12em',
                }}
              >
                Or Join
              </span>
              <div className="flex-grow border-t-4 border-zinc-800"></div>
            </div>

            <div className="flex flex-wrap items-end justify-center gap-3 w-full min-w-0">
              <div className="flex flex-col w-36 sm:w-40 shrink-0">
                <label
                  htmlFor="judgy-room-code"
                  style={{
                    display: 'block',
                    fontSize: '11px',
                    fontWeight: 900,
                    textTransform: 'uppercase',
                    letterSpacing: '0.09em',
                    color: THEME.textMuted,
                    marginBottom: '6px',
                    textAlign: 'left',
                  }}
                >
                  Room Code
                </label>
                <ComicInput
                  id="judgy-room-code"
                  type="text"
                  placeholder="CODE"
                  maxLength={4}
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value)}
                  accentColor={THEME.purple}
                  autoComplete="off"
                  style={{
                    textTransform: 'uppercase',
                    textAlign: 'center',
                    letterSpacing: '0.24em',
                    fontWeight: 900,
                  }}
                />
              </div>

              <div className="flex shrink-0">
                <JoinRoomButton onClick={handleJoinRoom} disabled={joiningRoom} />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --- LOBBY SCREEN ---
  if (roomData.status === 'lobby') {
    const lobbyEntries = Object.entries(roomData.players || {});
    const myPlayerEntry = lobbyEntries.find(([_, p]) => p.name === playerName);
    const isHost = myPlayerEntry ? Boolean(myPlayerEntry[1]?.isHost) : false;
    const lobbyPlayers = lobbyEntries.map(([key, p]) => ({ key, ...p }));
    const canStartGame = lobbyPlayers.length >= 3;
    const activePacks = Array.isArray(roomData.selectedPacks) && roomData.selectedPacks.length > 0
      ? roomData.selectedPacks
      : availablePacks;
    const drawingEnabled = roomData.drawingEnabled ?? true;

    return (
      <div className="min-h-screen comic-bg text-white p-6 flex flex-col items-center justify-center">
        {bannerStyleTag}
        {renderDarkSoulsJudgeBanner()}
        <div
          className="comic-panel p-6 sm:p-7 rounded-3xl flex flex-col box-border mx-auto comic-glow-gold gap-6"
          style={{ width: '480px', maxWidth: '100%' }}
        >
          <div className="flex justify-between items-start w-full gap-4">
            <div>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 900,
                  textTransform: 'uppercase',
                  letterSpacing: '0.1em',
                  color: THEME.textMuted,
                }}
              >
                Room Code
              </span>
              <h2
                className="text-4xl font-black tracking-widest drop-shadow-[2px_2px_0px_#000] mt-0.5"
                style={{ color: THEME.gold }}
              >
                {currentRoom}
              </h2>
              <div className="flex items-center gap-2.5 flex-wrap mt-3">
                <ComicButton
                  onClick={handleLeaveRoom}
                  bg="#be123c"
                  hoverBg="#e11d48"
                  color={THEME.textLight}
                  size="sm"
                >
                  Leave Room
                </ComicButton>
                <ComicButton
                  onClick={handleToggleMute}
                  title={isMuted ? 'Unmute Sound' : 'Mute Sound'}
                  bg={isMuted ? '#3f3f46' : THEME.green}
                  hoverBg={isMuted ? '#52525b' : THEME.greenHover}
                  color={THEME.textLight}
                  size="sm"
                >
                  {isMuted ? '🔇 Muted' : '🔊 Sound'}
                </ComicButton>
              </div>
            </div>

            <div className="text-right shrink-0">
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 900,
                  textTransform: 'uppercase',
                  letterSpacing: '0.1em',
                  color: THEME.gold,
                }}
              >
                Winning Score
              </span>
              {isHost ? (
                <div className="flex justify-end mt-1.5">
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      backgroundColor: THEME.panelDark,
                      border: `3px solid ${THEME.ink}`,
                      borderRadius: '14px',
                      padding: '4px 6px',
                      boxShadow: `3px 3px 0px ${THEME.ink}`,
                    }}
                  >
                    <ComicButton
                      onClick={() => handleUpdateWinningScore((roomData.winningScore || 5) - 1)}
                      bg={THEME.surfaceDark}
                      hoverBg={THEME.purpleSoft}
                      color={THEME.gold}
                      size="icon"
                      aria-label="Decrease winning score"
                    >
                      -
                    </ComicButton>
                    <span
                      style={{
                        minWidth: '2.2rem',
                        textAlign: 'center',
                        color: THEME.gold,
                        fontWeight: 900,
                        fontSize: '16px',
                      }}
                    >
                      {roomData.winningScore || 5}
                    </span>
                    <ComicButton
                      onClick={() => handleUpdateWinningScore((roomData.winningScore || 5) + 1)}
                      bg={THEME.surfaceDark}
                      hoverBg={THEME.purpleSoft}
                      color={THEME.gold}
                      size="icon"
                      aria-label="Increase winning score"
                    >
                      +
                    </ComicButton>
                  </div>
                </div>
              ) : (
                <p
                  className="text-2xl font-black drop-shadow-[2px_2px_0px_#000] mt-1"
                  style={{ color: THEME.gold }}
                >
                  {roomData.winningScore || 5} pts
                </p>
              )}
            </div>
          </div>

          <div
            className="flex items-center justify-between gap-3 w-full px-4 py-3 rounded-2xl box-border"
            style={{
              backgroundColor: THEME.panelDark,
              border: `3px solid ${THEME.ink}`,
              boxShadow: `3px 3px 0px ${THEME.ink}`,
            }}
          >
            <div>
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 900,
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  color: THEME.gold,
                  display: 'block',
                }}
              >
                🎨 Judge Sketchpad
              </span>
              <span style={{ fontSize: '11px', fontWeight: 700, color: '#d4d4d8' }}>
                Judge draws live hints below the round board
              </span>
            </div>
            {isHost ? (
              <ComicButton
                onClick={handleToggleDrawing}
                bg={drawingEnabled ? THEME.purpleTranslucent : THEME.surfaceDark}
                hoverBg={drawingEnabled ? THEME.purple : '#27243d'}
                color={drawingEnabled ? THEME.gold : '#a1a1aa'}
                size="sm"
              >
                {drawingEnabled ? 'ON' : 'OFF'}
              </ComicButton>
            ) : (
              <span
                style={{
                  padding: '5px 12px',
                  borderRadius: '11px',
                  backgroundColor: drawingEnabled ? THEME.purpleTranslucent : THEME.surfaceDark,
                  color: drawingEnabled ? THEME.gold : '#a1a1aa',
                  border: `2px solid ${THEME.ink}`,
                  fontSize: '11px',
                  fontWeight: 900,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                }}
              >
                {drawingEnabled ? 'ON' : 'OFF'}
              </span>
            )}
          </div>

          <div className="flex flex-col w-full gap-2.5">
            <div className="flex justify-between items-center w-full">
              <h3
                style={{
                  fontSize: '11px',
                  fontWeight: 900,
                  textTransform: 'uppercase',
                  letterSpacing: '0.09em',
                  color: THEME.textMuted,
                  margin: 0,
                }}
              >
                Card Packs ({activePacks.length} Active)
              </h3>
              {isHost && availablePacks.length > 0 && (
                <ComicButton
                  onClick={() =>
                    update(ref(db, `rooms/${currentRoom}`), { selectedPacks: availablePacks })
                  }
                  bg={THEME.surfaceDark}
                  hoverBg={THEME.purpleSoft}
                  color={THEME.gold}
                  size="xs"
                >
                  Select All
                </ComicButton>
              )}
            </div>

            <div className="flex flex-wrap gap-2.5 w-full">
              {availablePacks.map((pack) => {
                const isSelected = activePacks.includes(pack);
                const topicCount = greenCards.filter(c => c.pack === pack).length;
                const responseCount = purpleCards.filter(c => c.pack === pack).length;

                return (
                  <button
                    key={pack}
                    type="button"
                    disabled={!isHost}
                    onClick={() => isHost && handleTogglePack(pack)}
                    style={{
                      appearance: 'none',
                      WebkitAppearance: 'none',
                      fontFamily: 'inherit',
                      padding: '7px 14px',
                      borderRadius: '12px',
                      backgroundColor: isSelected ? THEME.purpleTranslucent : THEME.panelDark,
                      color: isSelected ? THEME.gold : '#a1a1aa',
                      border: `2px solid ${THEME.ink}`,
                      boxShadow: isSelected ? `3px 3px 0px ${THEME.ink}` : `2px 2px 0px ${THEME.ink}`,
                      opacity: isSelected ? 1 : 0.78,
                      fontSize: '12px',
                      fontWeight: 900,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      cursor: isHost ? 'pointer' : 'default',
                      transition: 'transform 120ms ease, background-color 120ms ease',
                    }}
                  >
                    <span style={{ color: isSelected ? THEME.gold : '#a1a1aa' }}>
                      {isSelected ? '✓' : '+'} {pack}
                    </span>
                    <span
                      style={{
                        fontSize: '10px',
                        color: isSelected ? THEME.textLight : '#71717a',
                        fontWeight: 700,
                      }}
                    >
                      ({topicCount} Topic Cards / {responseCount} Response Cards)
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col items-center w-full gap-3">
            <h3
              style={{
                fontSize: '11px',
                fontWeight: 900,
                textTransform: 'uppercase',
                letterSpacing: '0.09em',
                color: THEME.textMuted,
                margin: 0,
                width: '100%',
                textAlign: 'left',
              }}
            >
              Players in Lobby ({lobbyPlayers.length})
            </h3>
            <ul
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                width: '100%',
                padding: 0,
                margin: 0,
                listStyle: 'none',
                boxSizing: 'border-box',
              }}
            >
              {lobbyPlayers.map((p) => (
                <li
                  key={p.key}
                  className="px-4 py-2.5 rounded-2xl flex items-center justify-between w-full box-border"
                  style={{
                    backgroundColor: THEME.panelDark,
                    border: `3px solid ${THEME.ink}`,
                    boxShadow: `3px 3px 0px ${THEME.ink}`,
                  }}
                >
                  <span className="font-bold text-white text-sm truncate pr-2">
                    {p.name} {p.isHost && '👑'}
                  </span>
                  {p.isHost && (
                    <span
                      style={{
                        padding: '3px 9px',
                        borderRadius: '9999px',
                        backgroundColor: THEME.goldSoft,
                        color: THEME.gold,
                        border: `1.5px solid ${THEME.ink}`,
                        fontSize: '10px',
                        fontWeight: 900,
                        letterSpacing: '0.08em',
                        textTransform: 'uppercase',
                      }}
                    >
                      HOST
                    </span>
                  )}
                </li>
              ))}
            </ul>

            {isHost ? (
              <div className="flex flex-col items-center w-full pt-2 gap-2.5">
                <StartGameButton onClick={handleStartGame} disabled={!canStartGame} />
                {!canStartGame && (
                  <p style={{ fontSize: '12px', fontWeight: 800, color: THEME.gold, margin: 0 }}>
                    Need at least 3 players to start the game!
                  </p>
                )}
              </div>
            ) : (
              <div
                className="text-center font-bold p-3.5 rounded-2xl w-full box-border text-sm"
                style={{
                  backgroundColor: THEME.panelDark,
                  color: THEME.gold,
                  border: `3px solid ${THEME.ink}`,
                  boxShadow: `3px 3px 0px ${THEME.ink}`,
                }}
              >
                Waiting for the Host to start the game...
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- WIN SCREEN ---
  if (roomData.status === 'game-over') {
    const goalScore = roomData.winningScore || 5;
    return (
      <div className="min-h-screen comic-bg text-white p-6 flex flex-col items-center justify-center text-center">
        {bannerStyleTag}
        <div
          className="comic-panel p-8 rounded-3xl flex flex-col items-center box-border mx-auto comic-glow-gold"
          style={{ width: '480px', maxWidth: '100%' }}
        >
          <h1
            className="text-3xl sm:text-4xl font-black mb-3 drop-shadow-[2px_2px_0px_#000]"
            style={{ color: THEME.gold }}
          >
            WE HAVE A WINNER!
          </h1>
          <p className="text-xl sm:text-2xl font-black text-white mb-5">
            {roomData.winner} reached the target of {goalScore} points!
          </p>

          <div
            className="mb-6 p-4 rounded-2xl w-full box-border"
            style={{
              backgroundColor: THEME.panelDark,
              border: `3px solid ${THEME.ink}`,
              boxShadow: `3px 3px 0px ${THEME.ink}`,
            }}
          >
            <h3
              className="text-xs font-black uppercase tracking-wider mb-2.5 text-left"
              style={{ color: THEME.textMuted }}
            >
              Final Standings
            </h3>
            <div className="flex flex-col gap-2">
              {Object.entries(roomData.players || {})
                .map(([key, p]) => ({ key, ...p }))
                .sort((a, b) => (b.score || 0) - (a.score || 0))
                .map((p) => (
                  <div
                    key={p.key}
                    className="flex justify-between items-center px-3.5 py-2 rounded-xl"
                    style={{
                      backgroundColor: THEME.surfaceDark,
                      border: `2px solid ${THEME.ink}`,
                    }}
                  >
                    <span className="font-bold text-white text-sm">{p.name}</span>
                    <span className="font-black text-sm" style={{ color: THEME.gold }}>
                      {p.score || 0} pts
                    </span>
                  </div>
                ))}
            </div>
          </div>

          <PlayAgainButton
            onClick={async () => {
              const resetScores = {};
              const resetHands = {};
              const resetPlayers = {};
              Object.entries(roomData.players || {}).forEach(([k, p]) => {
                if (p.name) {
                  const nameKey = getScoreKey(p.name);
                  resetScores[nameKey] = 0;
                  resetHands[nameKey] = null;
                }
                resetPlayers[k] = { ...p, score: 0, queuedNextRound: false, hand: null, initialHand: null };
              });
              await update(ref(db, `rooms/${currentRoom}`), {
                status: 'lobby',
                drawing: null,
                winner: null,
                submissions: null,
                judgePick: null,
                roundWinner: null,
                judgeBanner: null,
                scores: resetScores,
                hands: resetHands,
                players: resetPlayers
              });
            }}
          />
        </div>
      </div>
    );
  }

  const playersMap = roomData.players || {};
  const myPlayerObj =
    (myPlayerKeyRef.current && playersMap[myPlayerKeyRef.current]) ||
    Object.values(playersMap).find(p => p.name === playerName);
  const isQueuedNextRound = Boolean(myPlayerObj?.queuedNextRound);

  const isCurrentJudge = !isQueuedNextRound && roomData.judge && playersMap[roomData.judge]?.name === playerName;
  const hasSubmitted = roomData.submissions && Object.keys(roomData.submissions).some(
    k => playersMap[k]?.name === playerName
  );
  const requiredPick = roomData.currentGreen?.pick || 1;
  const drawingEnabled = roomData.drawingEnabled ?? true;
  const currentJudgeName = playersMap[roomData.judge]?.name || 'Judge';

  const activePlayerKeys = Object.keys(playersMap).filter(k => !playersMap[k]?.queuedNextRound);
  const totalPlayersCount = activePlayerKeys.length;
  const submissionsCount = Object.keys(roomData.submissions || {})
    .filter(k => k !== roomData.judge && playersMap[k] && !playersMap[k]?.queuedNextRound).length;
  const selectedWinnerKey = roomData.judgePick || null;

  const phaseGlowClass =
    roomData.status === 'judging' || roomData.status === 'round-result'
      ? 'comic-glow-purple'
      : 'comic-glow-gold';

  const isJudgeActivePlayingRound = roomData.status === 'playing' && isCurrentJudge && !isQueuedNextRound;
  const showLiveSketchBesidePrompt =
    roomData.status === 'playing' && drawingEnabled && !isQueuedNextRound && !isCurrentJudge;
  const showEnlargedSketchBelowJudgeBoard =
    roomData.status === 'playing' && drawingEnabled && isCurrentJudge && !isQueuedNextRound;

  const renderJudgeStatusPanel = () => (
    <div
      className="comic-panel text-center p-5 rounded-3xl comic-glow-purple box-border"
      style={{ width: '480px', maxWidth: '100%' }}
    >
      <h3 className="text-lg font-black mb-1.5" style={{ color: THEME.gold }}>
        YOU ARE THE JUDGE!
      </h3>
      <p className="text-zinc-200 text-xs font-bold mb-2.5">Waiting for players to submit their cards...</p>
      <p className="text-zinc-200 text-xs font-bold mb-2.5">
        他のプレイヤーがこのカードの意味を理解できない場合は、下にあるSKETCHPADを使ってください！できるだけ、日本語は使わないでください！
      </p>
      <p className="text-xs font-black" style={{ color: THEME.gold }}>
        Submissions: {submissionsCount} / {Math.max(0, totalPlayersCount - 1)}
      </p>
    </div>
  );

  return (
    <div className="min-h-screen comic-bg text-white p-6 flex flex-col items-center">
      {bannerStyleTag}
      {renderDarkSoulsJudgeBanner()}

      {/* Header & Scoreboard */}
      <div
        className={`w-full max-w-5xl flex flex-wrap justify-between items-center gap-4 mb-8 comic-panel px-5 py-3.5 rounded-2xl ${phaseGlowClass}`}
      >
        <div className="flex items-center gap-2.5 flex-wrap">
          <span
            style={{
              padding: '4px 10px',
              borderRadius: '10px',
              backgroundColor: THEME.panelDark,
              color: THEME.gold,
              border: `2px solid ${THEME.ink}`,
              fontSize: '11px',
              fontWeight: 900,
              letterSpacing: '0.06em',
            }}
          >
            ROOM: {currentRoom} · GOAL: {roomData.winningScore || 5}
          </span>
          <ComicButton
            onClick={handleLeaveRoom}
            bg="#be123c"
            hoverBg="#e11d48"
            color={THEME.textLight}
            size="xs"
          >
            Leave
          </ComicButton>
          <ComicButton
            onClick={handleToggleMute}
            title={isMuted ? 'Unmute Sound' : 'Mute Sound'}
            bg={isMuted ? '#3f3f46' : THEME.green}
            hoverBg={isMuted ? '#52525b' : THEME.greenHover}
            color={THEME.textLight}
            size="xs"
          >
            {isMuted ? '🔇' : '🔊'}
          </ComicButton>
        </div>

        <div className="flex items-center flex-wrap justify-center gap-2">
          {Object.entries(playersMap).map(([pKey, p]) => {
            const isJudgeChip = roomData.judge && playersMap[roomData.judge]?.name === p.name;
            return (
              <span
                key={pKey}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '4px 10px',
                  borderRadius: '10px',
                  backgroundColor: isJudgeChip ? THEME.purpleSoft : THEME.panelDark,
                  color: isJudgeChip ? THEME.textMuted : THEME.textLight,
                  border: `2px solid ${THEME.ink}`,
                  fontSize: '12px',
                  fontWeight: 800,
                }}
              >
                <span>{p.name}</span>
                <strong style={{ color: THEME.gold, fontWeight: 900 }}>{p.score || 0} pts</strong>
                {isJudgeChip && <span>👑</span>}
                {p.queuedNextRound && (
                  <span style={{ color: THEME.gold, fontSize: '10px' }}>(next)</span>
                )}
              </span>
            );
          })}
        </div>

        <span
          style={{
            padding: '4px 10px',
            borderRadius: '10px',
            backgroundColor: THEME.panelDark,
            color: THEME.textMuted,
            border: `2px solid ${THEME.ink}`,
            fontSize: '11px',
            fontWeight: 900,
            letterSpacing: '0.06em',
          }}
        >
          JUDGE: <strong style={{ color: THEME.gold }}>{playersMap[roomData.judge]?.name || 'Player'}</strong>
        </span>
      </div>

      {/* Prompt Card Row: Judge sees YOU ARE THE JUDGE! beside GreenCard; non-judge players keep Sketch Pad beside GreenCard */}
      <div
        className="mb-10 w-full max-w-6xl"
        style={{
          display: 'flex',
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '32px',
        }}
      >
        {roomData.currentGreen && (
          <div ref={promptCardRef} style={{ flexShrink: 0 }}>
            <GreenCard
              text={roomData.currentGreen.text || ''}
              jp={roomData.currentGreen.jp || ''}
              isJudge={isCurrentJudge}
            />
          </div>
        )}

        {isJudgeActivePlayingRound && renderJudgeStatusPanel()}

        {showLiveSketchBesidePrompt && (
          <div
            style={{
              width: `${promptCardSize.width}px`,
              height: `${promptCardSize.height}px`,
              maxWidth: '100%',
              flexShrink: 0,
            }}
          >
            <JudgeDrawPad
              roomCode={currentRoom}
              mode="viewer"
              judgeName={currentJudgeName}
              width={promptCardSize.width}
              height={promptCardSize.height}
              palette={SKETCHPAD_PALETTE}
            />
          </div>
        )}
      </div>

      {/* ROUND WINNER REVEAL PHASE */}
      {roomData.status === 'round-result' && roomData.roundWinner ? (
        <div className="w-full max-w-5xl flex flex-col items-center mb-8">
          <div
            className="comic-panel text-center p-5 rounded-3xl mb-6 comic-glow-gold box-border mx-auto"
            style={{ width: '480px', maxWidth: '100%' }}
          >
            <p
              className="text-[11px] font-black uppercase tracking-widest mb-1"
              style={{ color: THEME.gold }}
            >
              ROUND WINNER
            </p>
            <h3
              className="text-2xl sm:text-3xl font-black drop-shadow-[2px_2px_0px_#000]"
              style={{ color: THEME.gold }}
            >
              {roomData.roundWinner.playerName || 'Player'}
            </h3>
            <p className="text-zinc-300 text-xs font-bold mt-1">
              Played the winning card! ({roomData.roundWinner.newScore || 0} / {roomData.winningScore || 5} pts)
            </p>
          </div>

          <div
            className="flex flex-wrap justify-center"
            style={{
              columnGap: '28px',
              rowGap: '24px',
              paddingInline: '8px',
            }}
          >
            {Object.entries(roomData.submissions || {}).map(([playerKey, sub]) => {
              const isRoundWinner = roomData.roundWinner.playerKey === playerKey;
              const ownerName = playersMap?.[playerKey]?.name || 'Player';
              return (
                <div
                  key={playerKey}
                  className={`select-none flex flex-col items-center gap-2 w-fit transition-transform duration-150 ${
                    isRoundWinner ? '-translate-y-1 scale-105' : 'opacity-65'
                  }`}
                  style={{ paddingInline: '4px' }}
                >
                  <span
                    style={{
                      padding: '3px 10px',
                      borderRadius: '9999px',
                      backgroundColor: THEME.panelDark,
                      color: isRoundWinner ? THEME.gold : THEME.textMuted,
                      border: `2px solid ${THEME.ink}`,
                      fontSize: '11px',
                      fontWeight: 900,
                      letterSpacing: '0.06em',
                      textTransform: 'uppercase',
                    }}
                  >
                    {isRoundWinner ? `🏆 ${ownerName}` : ownerName}
                  </span>
                  <div className="flex flex-col gap-2">
                    {sub?.cards?.map((cardObj, i) => (
                      <div
                        key={i}
                        className="transition-all duration-150"
                        style={
                          isRoundWinner
                            ? { filter: `drop-shadow(0 0 16px ${THEME.goldGlow})` }
                            : undefined
                        }
                      >
                        <PurpleCard
                          text={cardObj?.text || ''}
                          jp={cardObj?.jp || ''}
                          selected={false}
                          noHover={true}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {isCurrentJudge ? (
            <div className="mt-6">
              <NextRoundButton
                onClick={handleAdvanceFromRoundResult}
                label={roomData.roundWinner.isGameOver ? 'See Final Results!' : 'Next Round'}
              />
            </div>
          ) : (
            <p className="mt-6 text-xs font-bold" style={{ color: THEME.gold }}>
              Waiting for {playersMap[roomData.judge]?.name || 'Judge'} to start the next round...
            </p>
          )}
        </div>
      ) : isQueuedNextRound ? (
        <div className="w-full max-w-5xl flex flex-col items-center mb-8">
          <div
            className="comic-panel text-center p-5 rounded-3xl mb-5 comic-glow-gold box-border mx-auto"
            style={{ width: '480px', maxWidth: '100%' }}
          >
            <h3 className="text-lg font-black mb-1.5" style={{ color: THEME.gold }}>
              YOU&apos;RE IN!
            </h3>
            <p className="text-zinc-200 text-xs font-bold">
              Your cards are ready—you&apos;ll jump in on the next round.
            </p>
          </div>
        </div>
      ) : roomData.status === 'judging' ? (
        isCurrentJudge ? (
          <div className="w-full max-w-5xl flex flex-col items-center mb-8">
            <h3
              className="text-xl font-black mb-2 drop-shadow tracking-wide"
              style={{ color: THEME.gold }}
            >
              SELECT THE WINNER!
            </h3>
            <p className="text-zinc-300 text-xs font-bold mb-5">
              All submissions are in. Tap a selection to pick it, then hit submit:
            </p>
            <div
              className="flex flex-wrap justify-center"
              style={{
                columnGap: '28px',
                rowGap: '24px',
                paddingInline: '8px',
              }}
            >
              {Object.entries(roomData.submissions || {}).map(([playerKey, sub]) => {
                const isWinnerSelected = selectedWinnerKey === playerKey;
                return (
                  <div
                    key={playerKey}
                    onClick={() => handleSelectWinner(playerKey)}
                    className={`cursor-pointer select-none flex flex-col gap-2 w-fit transition-transform duration-150 ${
                      isWinnerSelected ? '-translate-y-1 scale-105' : 'hover:scale-[1.02]'
                    }`}
                    style={{ paddingInline: '4px' }}
                  >
                    <div className="flex flex-col gap-2">
                      {sub?.cards?.map((cardObj, i) => (
                        <div
                          key={i}
                          className="transition-all duration-150"
                          style={
                            isWinnerSelected
                              ? { filter: `drop-shadow(0 0 16px ${THEME.goldGlow})` }
                              : undefined
                          }
                        >
                          <PurpleCard
                            text={cardObj?.text || ''}
                            jp={cardObj?.jp || ''}
                            selected={false}
                            noHover={true}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            {selectedWinnerKey && (
              <div className="mt-6">
                <SubmitButton
                  onClick={handleConfirmWinner}
                  disabled={submittingWinner}
                  label="CONFIRM WINNER!"
                />
              </div>
            )}
          </div>
        ) : (
          <div className="w-full max-w-5xl flex flex-col items-center mb-8">
            <div
              className="comic-panel text-center p-5 rounded-3xl mb-6 comic-glow-purple box-border mx-auto"
              style={{ width: '480px', maxWidth: '100%' }}
            >
              <h3 className="text-xl font-black mb-1.5" style={{ color: THEME.gold }}>
                JUDGING IN PROGRESS!
              </h3>
              <p className="text-zinc-200 text-xs font-bold">
                {selectedWinnerKey
                  ? `${playersMap[roomData.judge]?.name || 'Judge'} is eyeing a card...`
                  : `All cards submitted anonymously. ${playersMap[roomData.judge]?.name || 'Judge'} is reviewing them...`}
              </p>
            </div>

            <div
              className="flex flex-wrap justify-center"
              style={{
                columnGap: '28px',
                rowGap: '24px',
                paddingInline: '8px',
              }}
            >
              {Object.entries(roomData.submissions || {}).map(([playerKey, sub]) => {
                const isJudgeEyeing = selectedWinnerKey === playerKey;
                return (
                  <div
                    key={playerKey}
                    className={`select-none flex flex-col items-center gap-2 w-fit transition-transform duration-150 ${
                      isJudgeEyeing ? '-translate-y-1 scale-105' : ''
                    }`}
                    style={{ paddingInline: '4px' }}
                  >
                    {isJudgeEyeing && (
                      <span
                        style={{
                          padding: '3px 10px',
                          borderRadius: '9999px',
                          backgroundColor: THEME.panelDark,
                          color: THEME.gold,
                          border: `2px solid ${THEME.ink}`,
                          fontSize: '11px',
                          fontWeight: 900,
                          letterSpacing: '0.06em',
                          textTransform: 'uppercase',
                        }}
                      >
                        Hm... maybe this one?
                      </span>
                    )}
                    <div className="flex flex-col gap-2">
                      {sub?.cards?.map((cardObj, i) => (
                        <div
                          key={i}
                          className="transition-all duration-150"
                          style={
                            isJudgeEyeing
                              ? { filter: `drop-shadow(0 0 16px ${THEME.goldGlow})` }
                              : undefined
                          }
                        >
                          <PurpleCard
                            text={cardObj?.text || ''}
                            jp={cardObj?.jp || ''}
                            selected={false}
                            noHover={true}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )
      ) : isCurrentJudge ? (
        <div
          className="w-full max-w-6xl flex flex-col items-center mb-10"
          style={{ overflowAnchor: 'none' }}
        >
          {showEnlargedSketchBelowJudgeBoard && (
            <div
              className="w-full mx-auto flex justify-center mb-8"
              style={{ maxWidth: `${JUDGE_ROW_WIDTH}px` }}
            >
              <JudgeDrawPad
                roomCode={currentRoom}
                mode="judge"
                judgeName={currentJudgeName}
                width={JUDGE_ROW_WIDTH}
                height={JUDGE_PAD_HEIGHT}
                palette={SKETCHPAD_PALETTE}
              />
            </div>
          )}

          <h4 className="text-xs font-black text-zinc-400 uppercase tracking-widest mb-3">
            SUBMITTED CARDS (WAITING TO REVEAL)
          </h4>
          <div
            className="flex flex-wrap justify-center"
            style={{
              columnGap: '28px',
              rowGap: '24px',
              paddingInline: '8px',
            }}
          >
            {Array.from({ length: submissionsCount }).map((_, idx) => (
              <div key={idx} style={{ paddingInline: '4px' }}>
                <CardBack />
              </div>
            ))}
            {submissionsCount === 0 && (
              <p className="text-zinc-400 italic text-xs font-semibold">No submissions yet...</p>
            )}
          </div>
        </div>
      ) : hasSubmitted ? (
        <div className="w-full max-w-5xl flex flex-col items-center mb-8">
          <div
            className="comic-panel text-center p-5 rounded-3xl mb-5 comic-glow-gold box-border mx-auto"
            style={{ width: '480px', maxWidth: '100%' }}
          >
            <h3 className="text-lg font-black mb-1.5" style={{ color: THEME.gold }}>
              COMBO SUBMITTED!
            </h3>
            <p className="text-zinc-200 text-xs font-bold">Waiting for other players and the judge...</p>
            <p className="text-xs font-black mt-1.5" style={{ color: THEME.gold }}>
              Submissions: {submissionsCount} / {Math.max(0, totalPlayersCount - 1)}
            </p>
          </div>

          <h4 className="text-xs font-black text-zinc-400 uppercase tracking-widest mb-3">TABLE STATUS</h4>
          <div
            className="flex flex-wrap justify-center"
            style={{
              columnGap: '28px',
              rowGap: '24px',
              paddingInline: '8px',
            }}
          >
            {Array.from({ length: submissionsCount }).map((_, idx) => (
              <div key={idx} style={{ paddingInline: '4px' }}>
                <CardBack />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="w-full max-w-5xl flex flex-col items-center mb-8">
          <h3 className="text-base font-black text-zinc-200 mb-3 tracking-wider uppercase drop-shadow">
            SELECT {requiredPick} CARD{requiredPick > 1 ? 'S' : ''} FROM YOUR HAND:
          </h3>
          <div
            className="flex flex-wrap justify-center"
            style={{
              columnGap: '28px',
              rowGap: '20px',
              paddingInline: '8px',
            }}
          >
            {playerHand.map((card) => {
              const selectedIndex = selectedCards.findIndex(c => c.uniqueKey === card.uniqueKey);
              const isSelected = selectedIndex !== -1;
              return (
                <div
                  key={card.uniqueKey}
                  className="relative"
                  style={{ paddingInline: '4px' }}
                >
                  <PurpleCard
                    text={card.text}
                    jp={card.jp}
                    pack={card.pack}
                    selected={isSelected}
                    selectionIndex={selectedIndex}
                    onClick={() => handleCardClick(card)}
                  />
                </div>
              );
            })}
          </div>

          {selectedCards.length === requiredPick && (
            <div className="mt-6">
              <SubmitButton
                onClick={handleSubmitCard}
                label={requiredPick > 1 ? 'SUBMIT COMBO!' : 'SUBMIT CARD!'}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// --- UNIFIED COMIC UI CONTROLS ---
function ComicInput({
  accentColor = THEME.gold,
  style = {},
  ...props
}) {
  const [focused, setFocused] = useState(false);

  return (
    <input
      {...props}
      onFocus={(e) => {
        setFocused(true);
        props.onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        props.onBlur?.(e);
      }}
      style={{
        width: '100%',
        maxWidth: '100%',
        boxSizing: 'border-box',
        appearance: 'none',
        WebkitAppearance: 'none',
        fontFamily: 'inherit',
        backgroundColor: THEME.panelDark,
        color: THEME.textLight,
        border: `3px solid ${THEME.ink}`,
        borderRadius: '14px',
        padding: '10px 14px',
        fontSize: '14px',
        fontWeight: 700,
        lineHeight: 1.25,
        outline: 'none',
        boxShadow: focused
          ? `0 0 0 3px ${accentColor}, 3px 3px 0px ${THEME.ink}`
          : `3px 3px 0px ${THEME.ink}`,
        transition: 'box-shadow 120ms ease, transform 120ms ease',
        ...style,
      }}
    />
  );
}

function ComicButton({
  children,
  onClick,
  disabled = false,
  bg = THEME.surfaceDark,
  hoverBg = THEME.purpleSoft,
  color = THEME.textLight,
  size = 'sm',
  title,
  'aria-label': ariaLabel,
}) {
  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);

  const sizeMap = {
    xs: { padding: '5px 10px', fontSize: '11px', borderRadius: '10px', shadow: `2px 2px 0px ${THEME.ink}` },
    sm: { padding: '6px 12px', fontSize: '12px', borderRadius: '12px', shadow: `3px 3px 0px ${THEME.ink}` },
    icon: { width: '30px', height: '30px', padding: 0, fontSize: '14px', borderRadius: '9px', shadow: `2px 2px 0px ${THEME.ink}` },
  };

  const s = sizeMap[size] || sizeMap.sm;

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={ariaLabel}
      onMouseEnter={() => !disabled && setHovered(true)}
      onMouseLeave={() => {
        setHovered(false);
        setPressed(false);
      }}
      onMouseDown={() => !disabled && setPressed(true)}
      onMouseUp={() => setPressed(false)}
      style={{
        appearance: 'none',
        WebkitAppearance: 'none',
        fontFamily: 'inherit',
        boxSizing: 'border-box',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: s.width,
        height: s.height,
        padding: s.padding,
        borderRadius: s.borderRadius,
        backgroundColor: hovered ? hoverBg : bg,
        color,
        border: `2px solid ${THEME.ink}`,
        boxShadow: pressed ? `1px 1px 0px ${THEME.ink}` : s.shadow,
        transform: pressed ? 'translate(1px, 1px)' : 'translate(0, 0)',
        fontSize: s.fontSize,
        fontWeight: 900,
        letterSpacing: '0.07em',
        textTransform: 'uppercase',
        lineHeight: 1,
        opacity: disabled ? 0.45 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
        transition: 'background-color 110ms ease, transform 90ms ease, box-shadow 90ms ease',
      }}
    >
      {children}
    </button>
  );
}

// --- CUSTOM IMAGE BUTTON COMPONENTS ---
function HostLobbyButton({ onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group relative border-none bg-transparent p-0 transition-transform duration-150 select-none hover:scale-105 active:scale-95 cursor-pointer inline-flex items-center justify-center"
    >
      <img
        src={`${import.meta.env.BASE_URL}host-lobby-button.png`}
        alt="Host Lobby"
        className="w-40 sm:w-48 h-auto drop-shadow-[4px_4px_0px_rgba(0,0,0,1)] transition-all"
      />
    </button>
  );
}

// --- CUSTOM PLAY AGAIN BUTTON COMPONENT ---
function PlayAgainButton({ onClick, disabled = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`group relative border-none bg-transparent p-0 transition-transform duration-150 select-none inline-flex items-center justify-center ${
        disabled
          ? 'opacity-50 cursor-not-allowed grayscale'
          : 'hover:scale-105 active:scale-95 cursor-pointer'
      }`}
    >
      <img
        src={`${import.meta.env.BASE_URL}play-again-button.png`}
        alt="Play Again"
        className="w-44 sm:w-52 h-auto drop-shadow-[5px_5px_0px_rgba(0,0,0,1)] transition-all"
      />
    </button>
  );
}

// --- CUSTOM JOIN ROOM BUTTON COMPONENT ---
function JoinRoomButton({ onClick, disabled = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`group relative border-none bg-transparent p-0 transition-transform duration-150 select-none inline-flex items-center justify-center ${
        disabled
          ? 'opacity-50 cursor-not-allowed grayscale'
          : 'hover:scale-105 active:scale-95 cursor-pointer'
      }`}
    >
      <img
        src={`${import.meta.env.BASE_URL}join-room-button.png`}
        alt="Join Room"
        className="w-32 sm:w-38 h-auto drop-shadow-[4px_4px_0px_rgba(0,0,0,1)] transition-all"
      />
    </button>
  );
}

// --- CUSTOM START GAME BUTTON COMPONENT ---
function StartGameButton({ onClick, disabled = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`group relative border-none bg-transparent p-0 transition-transform duration-150 select-none inline-flex items-center justify-center ${
        disabled
          ? 'opacity-50 cursor-not-allowed grayscale'
          : 'hover:scale-105 active:scale-95 cursor-pointer'
      }`}
    >
      <img
        src={`${import.meta.env.BASE_URL}start-game-button.png`}
        alt="Start Game"
        className="w-44 sm:w-52 h-auto drop-shadow-[5px_5px_0px_rgba(0,0,0,1)] transition-all"
      />
    </button>
  );
}

// --- CUSTOM NEXT ROUND BUTTON COMPONENT ---
function NextRoundButton({ onClick, disabled = false, label = "Next Round" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`group relative border-none bg-transparent p-0 transition-transform duration-150 select-none inline-flex items-center justify-center ${
        disabled
          ? 'opacity-50 cursor-not-allowed grayscale'
          : 'hover:scale-105 active:scale-95 cursor-pointer'
      }`}
    >
      <img
        src={`${import.meta.env.BASE_URL}next-round-button.png`}
        alt={label}
        className="w-44 sm:w-52 h-auto drop-shadow-[5px_5px_0px_rgba(0,0,0,1)] transition-all"
      />
    </button>
  );
}

// --- CUSTOM SUBMIT BUTTON COMPONENT ---
function SubmitButton({ onClick, disabled, label = "SUBMIT CARD!" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`group relative border-none bg-transparent p-0 transition-transform duration-150 select-none inline-flex items-center justify-center ${
        disabled
          ? 'opacity-50 cursor-not-allowed grayscale'
          : 'hover:scale-105 active:scale-95 cursor-pointer animate-bounce'
      }`}
    >
      <img
        src={`${import.meta.env.BASE_URL}submit-card-button.png`}
        alt={label}
        className="w-44 sm:w-52 h-auto drop-shadow-[5px_5px_0px_0px_rgba(0,0,0,1)] transition-all"
      />
    </button>
  );
}