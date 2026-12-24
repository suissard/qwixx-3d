import { GameProvider, useGame } from './app/GameContext';
import {
  canInteractWithViewedSheet,
  formatPlayerDisplayName,
  getCurrentTempPick,
  getLockedCount,
  getPlayerAvatar,
} from './sim';
import { DiceArena3D } from './three/DiceArena3D';
import { ActionDock } from './ui/ActionDock';
import { ConfirmQuitModal } from './ui/ConfirmQuitModal';
import { FxCanvas } from './ui/FxCanvas';
import { GameHeader } from './ui/GameHeader';
import { GameJournal } from './ui/GameJournal';
import { ManualAllSheets } from './ui/ManualAllSheets';
import { ManualDiceSection } from './ui/ManualDiceSection';
import { PlayerStatusStrip } from './ui/PlayerStatusStrip';
import { ProfileModal } from './ui/ProfileModal';
import { RulesModal } from './ui/RulesModal';
import { Scorecard } from './ui/Scorecard';
import { SelfTestOverlay } from './ui/SelfTestOverlay';
import { SetupScreen } from './ui/SetupScreen';
import { ToastBanner } from './ui/ToastBanner';
import { VictoryModal } from './ui/VictoryModal';

function GameShell() {
  const {
    setup,
    state,
    toast,
    soundEnabled,
    rollRequestId,
    sheetEnterKey,
    shakeKey,
    rulesOpen,
    profileOpen,
    confirmQuitOpen,
    storageAvailable,
    currentDeviceProfile,
    selectTab,
    selectCount,
    cycleSetupAvatar,
    changeSetupPlayerName,
    commitSetupPlayerName,
    toggleSetupBot,
    setSetupBotLevel,
    setAiSpeed,
    toggleAiSpeed,
    startGame,
    requestRoll,
    finishRoll,
    setManualDie,
    undoManualDie,
    clearManualDice,
    submitManualDice,
    correctManualDice,
    tapCell,
    tapManualLockedCell,
    undoPick,
    confirmPhase1,
    confirmPhase2,
    applyLockLoserAlt,
    toggleWhiteDieP2,
    selectViewingPlayer,
    dismissManualRefusal,
    dismissLockLoser,
    toggleJournal,
    openVictoryModal,
    returnToSetup,
    toggleSound,
    setRulesOpen,
    setProfileOpen,
    setConfirmQuitOpen,
    saveDeviceProfile,
  } = useGame();

  const activePlayer = state.players[state.activePlayerIdx];
  const myPlayer = state.players.find((p) => p.id === 0) || state.players[0];
  const isManual = state.mode === 'MANUAL';

  return (
    <>
      <FxCanvas />
      <ToastBanner message={toast.message} visible={toast.visible} />

      {state.screen === 'SETUP' ? (
        <SetupScreen
          setup={setup}
          onSelectTab={selectTab}
          onSelectCount={selectCount}
          onCycleAvatar={cycleSetupAvatar}
          onChangePlayerName={changeSetupPlayerName}
          onCommitPlayerName={commitSetupPlayerName}
          onToggleBot={toggleSetupBot}
          onSetBotLevel={setSetupBotLevel}
          onSetAiSpeed={setAiSpeed}
          onStartLocal={() => startGame('LOCAL')}
          onStartManual={() => startGame('MANUAL')}
          onOpenProfile={() => setProfileOpen(true)}
          onOpenRules={() => setRulesOpen(true)}
        />
      ) : (
        <main
          id="game-screen"
          className="min-h-[100dvh] flex flex-col max-w-2xl mx-auto safe-game-main"
        >
          <GameHeader
            lockedCount={getLockedCount(state.lockedRows)}
            profileEmoji={myPlayer ? getPlayerAvatar(myPlayer).emoji : currentDeviceProfile.emoji}
            hasBot={state.players.some((p) => p.isBot)}
            aiSpeed={setup.aiSpeed}
            soundEnabled={soundEnabled}
            onToggleAiSpeed={toggleAiSpeed}
            onOpenProfile={() => setProfileOpen(true)}
            onToggleSound={toggleSound}
            onOpenRules={() => setRulesOpen(true)}
            onRequestRestart={() => setConfirmQuitOpen(true)}
          />

          <PlayerStatusStrip
            players={state.players}
            activePlayerIdx={state.activePlayerIdx}
            viewingPlayerIdx={state.viewingPlayerIdx}
            phase={state.phase}
            phase1Done={state.phase1Done}
            currentTempPick={getCurrentTempPick(state)}
            onSelectPlayer={selectViewingPlayer}
          />

          {isManual ? (
            <ManualDiceSection
              state={state}
              onSetDie={setManualDie}
              onUndoDie={undoManualDie}
              onClearDice={clearManualDice}
              onCorrectDice={correctManualDice}
              onToggleWhiteDie={toggleWhiteDieP2}
            />
          ) : (
            <DiceArena3D
              phase={state.phase}
              lockedRows={state.lockedRows}
              dice={state.dice}
              activePlayerName={
                activePlayer ? formatPlayerDisplayName(activePlayer, state.players) : ''
              }
              canRollByTap={Boolean(activePlayer && !activePlayer.isBot)}
              rollRequestId={rollRequestId}
              selectedWhiteDieForP2={state.selectedWhiteDieForP2}
              canFilterP2={state.phase === 'PHASE_2' && canInteractWithViewedSheet(state)}
              onRequestRoll={() => requestRoll(false)}
              onRollSettled={finishRoll}
              onToggleWhiteDie={toggleWhiteDieP2}
            />
          )}

          <Scorecard
            state={state}
            sheetEnterKey={sheetEnterKey}
            shakeKey={shakeKey}
            onTapCell={tapCell}
            onTapManualLockedCell={tapManualLockedCell}
            onApplyLockLoserAlt={applyLockLoserAlt}
            onDismissManualRefusal={dismissManualRefusal}
            onDismissLockLoser={dismissLockLoser}
          />

          {isManual && (
            <ManualAllSheets state={state} onSelectPlayer={selectViewingPlayer} />
          )}

          <GameJournal
            entries={state.journal}
            players={state.players}
            expanded={state.journalExpanded}
            onToggleExpand={toggleJournal}
          />

          <ActionDock
            state={state}
            onRoll={() => requestRoll(false)}
            onSubmitManualDice={submitManualDice}
            onUndoPick={undoPick}
            onConfirmPhase1={confirmPhase1}
            onConfirmPhase2={confirmPhase2}
            onShowVictoryModal={openVictoryModal}
          />
        </main>
      )}

      <ProfileModal
        open={profileOpen}
        initialProfile={currentDeviceProfile}
        storageAvailable={storageAvailable}
        onSave={saveDeviceProfile}
        onClose={() => setProfileOpen(false)}
      />

      <VictoryModal
        open={state.victoryModalOpen}
        reasonText={state.victoryReason}
        players={state.players}
        onReplaySame={() => startGame(state.mode === 'MANUAL' ? 'MANUAL' : 'LOCAL')}
        onReturnSetup={returnToSetup}
      />

      <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />

      <ConfirmQuitModal
        open={confirmQuitOpen}
        onCancel={() => setConfirmQuitOpen(false)}
        onConfirm={returnToSetup}
      />
    </>
  );
}

function isSelfTestMode(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('selftest') === '1';
  } catch {
    return false;
  }
}

export function App() {
  return (
    <GameProvider>
      <GameShell />
      <SelfTestOverlay enabled={isSelfTestMode()} />
    </GameProvider>
  );
}
