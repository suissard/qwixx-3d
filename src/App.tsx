import { GameProvider, useGame, type NetProviderOptions } from './app/GameContext';
import {
  canInteractWithViewedSheet,
  formatPlayerDisplayName,
  getCurrentTempPick,
  getLockedCount,
  getPlayerAvatar,
} from './sim';
import { DiceArena3D } from './three/DiceArena3D';
import { ActionDock } from './ui/ActionDock';
import { ColorDiceIndicator } from './ui/ColorDiceIndicator';
import { ConfirmQuitModal } from './ui/ConfirmQuitModal';
import { FailoverBanner } from './ui/FailoverBanner';
import { FxCanvas } from './ui/FxCanvas';
import { GameHeader } from './ui/GameHeader';
import { GameJournal } from './ui/GameJournal';
import { ManualAllSheets } from './ui/ManualAllSheets';
import { ManualDiceSection } from './ui/ManualDiceSection';
import { OfflineSetupPanel } from './ui/OfflineSetupPanel';
import { PalmaresPage } from './ui/PalmaresPage';
import { PasteCodeModal } from './ui/PasteCodeModal';
import { PlayerStatusStrip } from './ui/PlayerStatusStrip';
import { ProfileModal } from './ui/ProfileModal';
import { QrScannerModal } from './ui/QrScannerModal';
import { RulesModal } from './ui/RulesModal';
import { Scorecard } from './ui/Scorecard';
import { SelfTestOverlay } from './ui/SelfTestOverlay';
import { SetupScreen } from './ui/SetupScreen';
import { ToastBanner } from './ui/ToastBanner';
import { VictoryModal } from './ui/VictoryModal';
import { WifiSetupPanel } from './ui/WifiSetupPanel';

function GameShell() {
  const {
    setup,
    state,
    net,
    wifiCodeInput,
    toast,
    soundEnabled,
    rollRequestId,
    sheetEnterKey,
    shakeKey,
    rulesOpen,
    profileOpen,
    palmaresOpen,
    confirmQuitOpen,
    history,
    qrScanner,
    pasteModal,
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
    startMultiHostGame,
    setWifiCodeInput,
    cycleNetworkProfileAvatar,
    changeNetworkProfileName,
    commitNetworkProfileName,
    createWifiHost,
    joinWifiRoom,
    resumeSavedWifiGame,
    abandonSavedWifiGame,
    dismissFailoverBanner,
    retryHostReconnect,
    startWifiQrScan,
    cancelWifiPairing,
    retryWifiPairing,
    copyWifiShare,
    getWifiShareInfo,
    initOfflineHost,
    createOfflineOffer,
    cancelOfflinePair,
    copyOfflineOffer,
    scanOfflineAnswer,
    pasteOfflineAnswer,
    scanOfflineOfferAsGuest,
    copyOfflineAnswer,
    addLobbyBot,
    removeLobbyBot,
    disconnectNetwork,
    closeQrScanner,
    closePasteModal,
    requestRoll,
    finishRoll,
    emitDiceFrame,
    emitDiceFinal,
    registerDiceRemoteBridge,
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
    skipOfflinePhase1,
    skipOfflineTurn,
    applyLockLoserAlt,
    toggleWhiteDieP2,
    selectViewingPlayer,
    backToMySheet,
    dismissManualRefusal,
    dismissLockLoser,
    toggleJournal,
    openVictoryModal,
    returnToSetup,
    toggleSound,
    setRulesOpen,
    setProfileOpen,
    setPalmaresOpen,
    setConfirmQuitOpen,
    saveDeviceProfile,
  } = useGame();

  const isMulti = state.mode === 'MULTI_HOST' || state.mode === 'MULTI_GUEST';
  const isMultiGuest = state.mode === 'MULTI_GUEST';
  const activePlayer = state.players[state.activePlayerIdx];
  const myPlayer =
    state.players.find((p) => p.id === (isMulti ? state.myPlayerId : 0)) || state.players[0];
  const isManual = state.mode === 'MANUAL';
  const canRollByTap = Boolean(
    activePlayer && !activePlayer.isBot && (!isMulti || activePlayer.id === state.myPlayerId),
  );
  const wifiShare = getWifiShareInfo();

  return (
    <>
      <FxCanvas />
      <ToastBanner message={toast.message} visible={toast.visible} />

      {palmaresOpen ? (
        <PalmaresPage
          history={history}
          onClose={() => setPalmaresOpen(false)}
        />
      ) : state.screen === 'SETUP' ? (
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
          onOpenPalmares={() => setPalmaresOpen(true)}
          onOpenProfile={() => setProfileOpen(true)}
          onOpenRules={() => setRulesOpen(true)}
          wifiPanel={
            <WifiSetupPanel
              profile={setup.wifiProfile}
              net={net}
              shareUrl={wifiShare.url}
              isWebUrl={wifiShare.isWebUrl}
              codeInput={wifiCodeInput}
              onChangeCodeInput={setWifiCodeInput}
              onCycleProfileAvatar={cycleNetworkProfileAvatar}
              onChangeProfileName={changeNetworkProfileName}
              onCommitProfileName={commitNetworkProfileName}
              onCreateHost={createWifiHost}
              onJoinRoom={joinWifiRoom}
              onResumeSavedGame={resumeSavedWifiGame}
              onAbandonSavedGame={abandonSavedWifiGame}
              onStartQrScan={startWifiQrScan}
              onCancelPairing={cancelWifiPairing}
              onRetryPairing={retryWifiPairing}
              onCopyShare={copyWifiShare}
              onAddBot={addLobbyBot}
              onRemoveBot={removeLobbyBot}
              onStartMultiHost={startMultiHostGame}
              onDisconnect={disconnectNetwork}
            />
          }
          offlinePanel={
            <OfflineSetupPanel
              profile={setup.offlineProfile}
              net={net}
              onCycleProfileAvatar={cycleNetworkProfileAvatar}
              onChangeProfileName={changeNetworkProfileName}
              onCommitProfileName={commitNetworkProfileName}
              onInitHost={initOfflineHost}
              onCreateOffer={createOfflineOffer}
              onCancelPair={cancelOfflinePair}
              onCopyOffer={copyOfflineOffer}
              onScanAnswer={scanOfflineAnswer}
              onPasteAnswer={pasteOfflineAnswer}
              onScanOfferAsGuest={scanOfflineOfferAsGuest}
              onCopyAnswer={copyOfflineAnswer}
              onAddBot={addLobbyBot}
              onRemoveBot={removeLobbyBot}
              onStartMultiHost={startMultiHostGame}
              onDisconnect={disconnectNetwork}
            />
          }
        />
      ) : state.journalExpanded ? (
        <GameJournal
          entries={state.journal}
          players={state.players}
          onOpenPalmares={() => setPalmaresOpen(true)}
          onClose={toggleJournal}
        />
      ) : (
        <main
          id="game-screen"
          className="viewport-shell h-[100dvh] overflow-hidden flex flex-col max-w-2xl mx-auto"
        >
          <GameHeader
            lockedCount={getLockedCount(state.lockedRows)}
            profileEmoji={myPlayer ? getPlayerAvatar(myPlayer).emoji : currentDeviceProfile.emoji}
            hasBot={state.players.some((p) => p.isBot)}
            aiSpeed={setup.aiSpeed}
            soundEnabled={soundEnabled}
            isMulti={isMulti}
            isMultiGuest={isMultiGuest}
            netTransport={net.transport}
            roomCode={net.roomCode}
            journalCount={state.journal.length}
            onToggleAiSpeed={toggleAiSpeed}
            onOpenJournal={toggleJournal}
            onOpenProfile={() => setProfileOpen(true)}
            onToggleSound={toggleSound}
            onOpenRules={() => setRulesOpen(true)}
            onRequestRestart={() => setConfirmQuitOpen(true)}
          />

          {isMulti && (
            <FailoverBanner
              banner={net.failoverBanner}
              onDismiss={dismissFailoverBanner}
              onRetry={retryHostReconnect}
            />
          )}

          <div id="game-screen-body" className="flex-1 min-h-0 overflow-y-auto safe-game-main">
            <PlayerStatusStrip
              players={state.players}
              activePlayerIdx={state.activePlayerIdx}
              viewingPlayerIdx={state.viewingPlayerIdx}
              phase={state.phase}
              phase1Done={state.phase1Done}
              currentTempPick={getCurrentTempPick(state)}
              phase2Pick={state.phase2Pick}
              isMulti={isMulti}
              myPlayerId={state.myPlayerId}
              onSelectPlayer={selectViewingPlayer}
            />

            <ColorDiceIndicator state={state} />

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
                canRollByTap={canRollByTap}
                isMulti={isMulti}
                rollRequestId={rollRequestId}
                selectedWhiteDieForP2={state.selectedWhiteDieForP2}
                canFilterP2={state.phase === 'PHASE_2' && canInteractWithViewedSheet(state)}
                onRequestRoll={() => requestRoll(false)}
                onRollSettled={finishRoll}
                onToggleWhiteDie={toggleWhiteDieP2}
                onEmitDiceFrame={emitDiceFrame}
                onEmitDiceFinal={emitDiceFinal}
                onRegisterRemoteBridge={registerDiceRemoteBridge}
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
              onBackToMySheet={backToMySheet}
            />

            {isManual && (
              <ManualAllSheets state={state} onSelectPlayer={selectViewingPlayer} />
            )}
          </div>

          <ActionDock
            state={state}
            onRoll={() => requestRoll(false)}
            onSubmitManualDice={submitManualDice}
            onUndoPick={undoPick}
            onConfirmPhase1={confirmPhase1}
            onConfirmPhase2={confirmPhase2}
            onSkipOfflineP1={skipOfflinePhase1}
            onSkipOfflineTurn={skipOfflineTurn}
            onBackToMySheet={backToMySheet}
            onShowVictoryModal={openVictoryModal}
          />
        </main>
      )}

      <QrScannerModal
        open={qrScanner.open}
        title={qrScanner.title}
        onDetected={qrScanner.onDetected}
        onFallbackPaste={qrScanner.onFallbackPaste}
        onClose={() => closeQrScanner(true)}
      />

      <PasteCodeModal
        open={pasteModal.open}
        title={pasteModal.title}
        onSubmit={pasteModal.onSubmit}
        onClose={closePasteModal}
      />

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
        isMultiGuest={isMultiGuest}
        onReplaySame={() => {
          if (state.mode === 'MULTI_HOST') startMultiHostGame();
          else startGame(state.mode === 'MANUAL' ? 'MANUAL' : 'LOCAL');
        }}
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

export function App({ netOptions }: { netOptions?: NetProviderOptions } = {}) {
  return (
    <GameProvider netOptions={netOptions}>
      <GameShell />
      <SelfTestOverlay enabled={isSelfTestMode()} />
    </GameProvider>
  );
}
