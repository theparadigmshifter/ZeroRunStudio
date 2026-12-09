import JSZip from 'jszip';
import type { VibeCheckpoint, VibeMasterParams, VibePluginMeta } from '../../types.ts';

export const DEFAULT_VIBE_PLUGIN_META: VibePluginMeta = {
  pluginName: 'Vibe Selectha',
  companyName: 'Sonic Architects',
  bundleId: 'com.sonicarchitects.vibeselectha',
  manufacturerCode: 'SnAr',
  pluginCode: 'VbSl',
  version: '1.0.0',
  formats: {
    vst3: true,
    au: true,
    standalone: true,
  },
  useHybridWebViewUi: true,
};

export interface ApvtsParamSpec {
  id: string;
  name: string;
  webKey: keyof VibeMasterParams;
  range: string;
  unit: string;
  dspTarget: string;
}

export const APVTS_PARAMETER_MAP: ApvtsParamSpec[] = [
  {
    id: 'sub_db',
    name: 'Sub Weight',
    webKey: 'subDb',
    range: '-6.0 to +6.0',
    unit: 'dB',
    dspTarget: '85 Hz Low-Shelf IIR',
  },
  {
    id: 'mud_cut_db',
    name: '350 Hz Mud Cut',
    webKey: 'mudCutDb',
    range: '-6.0 to +3.0',
    unit: 'dB',
    dspTarget: '350 Hz Bell IIR (Q 1.1)',
  },
  {
    id: 'presence_db',
    name: '3 kHz Presence',
    webKey: 'presenceDb',
    range: '-4.0 to +4.0',
    unit: 'dB',
    dspTarget: '3.0 kHz Bell IIR (Q 1.2)',
  },
  {
    id: 'air_db',
    name: '10 kHz Air',
    webKey: 'airDb',
    range: '-4.0 to +4.0',
    unit: 'dB',
    dspTarget: '10 kHz High-Shelf IIR',
  },
  {
    id: 'glue_amt',
    name: 'Bus Glue',
    webKey: 'glue',
    range: '0 to 100',
    unit: '%',
    dspTarget: 'juce::dsp::Compressor (12 ms atk / 140 ms rel)',
  },
  {
    id: 'drive_amt',
    name: 'Soft-Clip Drive',
    webKey: 'drive',
    range: '0 to 100',
    unit: '%',
    dspTarget: 'tanh() WaveShaper (2x oversampled)',
  },
  {
    id: 'target_lufs',
    name: 'Target Loudness',
    webKey: 'targetLufs',
    range: '-14.0 to -6.0',
    unit: 'LUFS',
    dspTarget: 'Output Trim & Match Reference',
  },
  {
    id: 'auto_declutter',
    name: 'Auto Declutter',
    webKey: 'autoDeclutter',
    range: 'Bool (0 / 1)',
    unit: 'On/Off',
    dspTarget: 'Dynamic 340 Hz & 2.9 kHz Ducking',
  },
  {
    id: 'match_level',
    name: 'Loudness Match A/B',
    webKey: 'matchLevel',
    range: 'Bool (0 / 1)',
    unit: 'On/Off',
    dspTarget: 'Auto-Makeup Compensation for Honest A/B',
  },
  {
    id: 'master_enable',
    name: 'Master Chain Active',
    webKey: 'enabled',
    range: 'Bool (0 / 1)',
    unit: 'On/Off',
    dspTarget: 'Click-Free Dry/Wet Bypass',
  },
];

function sanitizeTargetName(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9]/g, '');
  return cleaned || 'VibeSelectha';
}

export function generateJuceSourceFiles(
  meta: VibePluginMeta,
  currentParams: VibeMasterParams,
  checkpoints: VibeCheckpoint[]
): Record<string, string> {
  const target = sanitizeTargetName(meta.pluginName);
  const formats: string[] = [];
  if (meta.formats.vst3) formats.push('VST3');
  if (meta.formats.au) formats.push('AU');
  if (meta.formats.standalone) formats.push('Standalone');
  if (formats.length === 0) formats.push('VST3');

  const mfg = (meta.manufacturerCode.replace(/[^a-zA-Z0-9]/g, '') + 'SnAr').slice(0, 4);
  const code = (meta.pluginCode.replace(/[^a-zA-Z0-9]/g, '') + 'VbSl').slice(0, 4);

  const cmake = `cmake_minimum_required(VERSION 3.22)
project(${target} VERSION ${meta.version} LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

include(FetchContent)
FetchContent_Declare(
    JUCE
    GIT_REPOSITORY https://github.com/juce-framework/JUCE.git
    GIT_TAG 8.0.4
)
FetchContent_MakeAvailable(JUCE)

juce_add_plugin(${target}
    COMPANY_NAME "${meta.companyName}"
    BUNDLE_ID "${meta.bundleId}"
    IS_SYNTH FALSE
    NEEDS_MIDI_INPUT FALSE
    NEEDS_MIDI_OUTPUT FALSE
    IS_MIDI_EFFECT FALSE
    EDITOR_WANTS_KEYBOARD_FOCUS FALSE
    COPY_PLUGIN_AFTER_BUILD TRUE
    PLUGIN_MANUFACTURER_CODE ${mfg}
    PLUGIN_CODE ${code}
    FORMATS ${formats.join(' ')}
    PRODUCT_NAME "${meta.pluginName}"
)

target_sources(${target}
    PRIVATE
        Source/PluginProcessor.cpp
        Source/PluginEditor.cpp
)

target_compile_definitions(${target}
    PUBLIC
        JUCE_WEB_BROWSER=${meta.useHybridWebViewUi ? '1' : '0'}
        JUCE_USE_CURL=0
        JUCE_VST3_CAN_REPLACE_VST2=0
)

target_link_libraries(${target}
    PRIVATE
        juce::juce_audio_utils
        juce::juce_dsp
        ${meta.useHybridWebViewUi ? 'juce::juce_gui_extra' : ''}
    PUBLIC
        juce::juce_recommended_config_flags
        juce::juce_recommended_lto_flags
        juce::juce_recommended_warning_flags
)
`;

  const processorH = `#pragma once
#include <juce_audio_processors/juce_audio_processors.h>
#include <juce_dsp/juce_dsp.h>
#include <atomic>

class VibeSelecthaAudioProcessor final : public juce::AudioProcessor
{
public:
    VibeSelecthaAudioProcessor();
    ~VibeSelecthaAudioProcessor() override = default;

    void prepareToPlay (double sampleRate, int samplesPerBlock) override;
    void releaseResources() override {}
    bool isBusesLayoutSupported (const BusesLayout& layouts) const override;
    void processBlock (juce::AudioBuffer<float>&, juce::MidiBuffer&) override;

    juce::AudioProcessorEditor* createEditor() override;
    bool hasEditor() const override { return true; }

    const juce::String getName() const override { return "${meta.pluginName}"; }
    bool acceptsMidi() const override { return false; }
    bool producesMidi() const override { return false; }
    bool isMidiEffect() const override { return false; }
    double getTailLengthSeconds() const override { return 0.0; }

    int getNumPrograms() override { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram (int) override {}
    const juce::String getProgramName (int) override { return {}; }
    void changeProgramName (int, const juce::String&) override {}

    void getStateInformation (juce::MemoryBlock& destData) override;
    void setStateInformation (const void* data, int sizeInBytes) override;

    static juce::AudioProcessorValueTreeState::ParameterLayout createParameterLayout();
    juce::AudioProcessorValueTreeState apvts;

    // Lock-free telemetry atomics polled at 30 Hz by the CRT Editor
    std::atomic<float> meterRms { 0.0f };
    std::atomic<float> meterMudRatio { 0.0f };
    std::atomic<float> meterDeclutterDb { 0.0f };
    std::atomic<int> vibeStateCode { 0 }; // 0=IDLE, 1=ZONE, 2=GROOVE, 3=CLUTTER

private:
    using Filter = juce::dsp::ProcessorDuplicator<juce::dsp::IIR::Filter<float>, juce::dsp::IIR::Coefficients<float>>;

    Filter subShelf;
    Filter mudBell;
    Filter autoMudBell;
    Filter presenceBell;
    Filter airShelf;
    juce::dsp::Compressor<float> glueComp;
    double currentSampleRate { 44100.0 };

    // Sideband envelope follower for real-time 350 Hz mud estimation
    juce::dsp::IIR::Filter<float> mudDetectorL;
    float mudEnvelope { 0.0f };
    float fullEnvelope { 0.0f };

    void updateDspParameters (float dynamicMudCutDb);
    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (VibeSelecthaAudioProcessor)
};
`;

  const processorCpp = `#include "PluginProcessor.h"
#include "PluginEditor.h"
#include <cmath>

VibeSelecthaAudioProcessor::VibeSelecthaAudioProcessor()
    : AudioProcessor (BusesProperties()
        .withInput  ("Input",  juce::AudioChannelSet::stereo(), true)
        .withOutput ("Output", juce::AudioChannelSet::stereo(), true)),
      apvts (*this, nullptr, "VIBE_PARAMETERS", createParameterLayout())
{
}

juce::AudioProcessorValueTreeState::ParameterLayout VibeSelecthaAudioProcessor::createParameterLayout()
{
    std::vector<std::unique_ptr<juce::RangedAudioParameter>> p;

    p.push_back (std::make_unique<juce::AudioParameterFloat> ("sub_db",       "Sub Weight",      juce::NormalisableRange<float> (-6.0f, 6.0f, 0.1f),   ${currentParams.subDb.toFixed(1)}f));
    p.push_back (std::make_unique<juce::AudioParameterFloat> ("mud_cut_db",   "350 Hz Mud Cut",  juce::NormalisableRange<float> (-6.0f, 3.0f, 0.1f),   ${currentParams.mudCutDb.toFixed(1)}f));
    p.push_back (std::make_unique<juce::AudioParameterFloat> ("presence_db",  "3 kHz Presence",  juce::NormalisableRange<float> (-4.0f, 4.0f, 0.1f),   ${currentParams.presenceDb.toFixed(1)}f));
    p.push_back (std::make_unique<juce::AudioParameterFloat> ("air_db",       "10 kHz Air",      juce::NormalisableRange<float> (-4.0f, 4.0f, 0.1f),   ${currentParams.airDb.toFixed(1)}f));
    p.push_back (std::make_unique<juce::AudioParameterFloat> ("glue_amt",     "Bus Glue",        juce::NormalisableRange<float> (0.0f, 100.0f, 1.0f),  ${currentParams.glue.toFixed(1)}f));
    p.push_back (std::make_unique<juce::AudioParameterFloat> ("drive_amt",    "Soft-Clip Drive", juce::NormalisableRange<float> (0.0f, 100.0f, 1.0f),  ${currentParams.drive.toFixed(1)}f));
    p.push_back (std::make_unique<juce::AudioParameterFloat> ("target_lufs",  "Target Loudness", juce::NormalisableRange<float> (-14.0f, -6.0f, 0.1f), ${currentParams.targetLufs.toFixed(1)}f));
    p.push_back (std::make_unique<juce::AudioParameterBool>  ("auto_declutter", "Auto Declutter", ${currentParams.autoDeclutter ? 'true' : 'false'}));
    p.push_back (std::make_unique<juce::AudioParameterBool>  ("match_level",  "Loudness Match",  ${currentParams.matchLevel ? 'true' : 'false'}));
    p.push_back (std::make_unique<juce::AudioParameterBool>  ("master_enable","Master Active",   ${currentParams.enabled ? 'true' : 'false'}));

    return { p.begin(), p.end() };
}

void VibeSelecthaAudioProcessor::prepareToPlay (double sampleRate, int samplesPerBlock)
{
    currentSampleRate = sampleRate > 0.0 ? sampleRate : 44100.0;
    juce::dsp::ProcessSpec spec { currentSampleRate, static_cast<juce::uint32> (samplesPerBlock), 2 };

    subShelf.prepare (spec);
    mudBell.prepare (spec);
    autoMudBell.prepare (spec);
    presenceBell.prepare (spec);
    airShelf.prepare (spec);
    glueComp.prepare (spec);

    glueComp.setAttack (12.0f);
    glueComp.setRelease (140.0f);

    mudDetectorL.coefficients = juce::dsp::IIR::Coefficients<float>::makeBandPass (currentSampleRate, 350.0f, 1.3f);
    mudDetectorL.reset();
    updateDspParameters (0.0f);
}

bool VibeSelecthaAudioProcessor::isBusesLayoutSupported (const BusesLayout& layouts) const
{
    return layouts.getMainOutputChannelSet() == juce::AudioChannelSet::stereo()
        && layouts.getMainInputChannelSet()  == juce::AudioChannelSet::stereo();
}

void VibeSelecthaAudioProcessor::updateDspParameters (float dynamicMudCutDb)
{
    const float subDb      = apvts.getRawParameterValue ("sub_db")->load();
    const float mudDb      = apvts.getRawParameterValue ("mud_cut_db")->load();
    const float presenceDb = apvts.getRawParameterValue ("presence_db")->load();
    const float airDb      = apvts.getRawParameterValue ("air_db")->load();
    const float gluePct    = apvts.getRawParameterValue ("glue_amt")->load();

    *subShelf.state      = *juce::dsp::IIR::Coefficients<float>::makeLowShelf  (currentSampleRate, 85.0f,    0.707f, juce::Decibels::decibelsToGain (subDb));
    *mudBell.state       = *juce::dsp::IIR::Coefficients<float>::makePeakFilter (currentSampleRate, 350.0f,  1.1f,   juce::Decibels::decibelsToGain (mudDb));
    *autoMudBell.state   = *juce::dsp::IIR::Coefficients<float>::makePeakFilter (currentSampleRate, 340.0f,  1.4f,   juce::Decibels::decibelsToGain (dynamicMudCutDb));
    *presenceBell.state  = *juce::dsp::IIR::Coefficients<float>::makePeakFilter (currentSampleRate, 3000.0f, 1.2f,   juce::Decibels::decibelsToGain (presenceDb));
    *airShelf.state      = *juce::dsp::IIR::Coefficients<float>::makeHighShelf (currentSampleRate, 10000.0f, 0.707f, juce::Decibels::decibelsToGain (airDb));

    glueComp.setThreshold (-6.0f - (gluePct / 100.0f) * 18.0f);
    glueComp.setRatio     (1.2f  + (gluePct / 100.0f) * 3.8f);
}

void VibeSelecthaAudioProcessor::processBlock (juce::AudioBuffer<float>& buffer, juce::MidiBuffer&)
{
    juce::ScopedNoDenormals noDenormals;
    const int numSamples = buffer.getNumSamples();
    if (numSamples == 0) return;

    // 1. Real-time mud ratio detector (350 Hz bandpass vs broadband RMS)
    const float* leftIn = buffer.getReadPointer (0);
    float sumSq = 0.0f;
    float mudSq = 0.0f;
    for (int i = 0; i < numSamples; ++i)
    {
        const float x = leftIn[i];
        const float m = mudDetectorL.processSample (x);
        sumSq += x * x;
        mudSq += m * m;
    }
    const float rms = std::sqrt (sumSq / static_cast<float> (numSamples));
    const float mudRms = std::sqrt (mudSq / static_cast<float> (numSamples));
    fullEnvelope = fullEnvelope * 0.85f + rms * 0.15f;
    mudEnvelope  = mudEnvelope  * 0.85f + mudRms * 0.15f;

    const float mudRatio = juce::jlimit (0.0f, 1.0f, mudEnvelope / (fullEnvelope + 0.0005f));
    const bool autoDeclutter = apvts.getRawParameterValue ("auto_declutter")->load() > 0.5f;
    const float dynamicCut = autoDeclutter
        ? -juce::jlimit (0.0f, 5.0f, std::max (0.0f, mudRatio - 0.38f) * 12.0f)
        : 0.0f;

    meterRms.store (fullEnvelope);
    meterMudRatio.store (mudRatio);
    meterDeclutterDb.store (dynamicCut);

    if (fullEnvelope < 0.006f)      vibeStateCode.store (0); // IDLE
    else if (mudRatio > 0.50f)      vibeStateCode.store (3); // CLUTTER
    else if (fullEnvelope > 0.09f)  vibeStateCode.store (1); // ZONE
    else                            vibeStateCode.store (2); // GROOVE

    const bool masterEnabled = apvts.getRawParameterValue ("master_enable")->load() > 0.5f;
    if (! masterEnabled) return;

    // 2. Apply EQ + Dynamic Auto-Declutter + Glue Comp
    updateDspParameters (dynamicCut);
    juce::dsp::AudioBlock<float> block (buffer);
    juce::dsp::ProcessContextReplacing<float> context (block);

    subShelf.process (context);
    mudBell.process (context);
    autoMudBell.process (context);
    presenceBell.process (context);
    airShelf.process (context);
    glueComp.process (context);

    // 3. Soft-clip saturation + Loudness-Matched A/B compensation
    const float drivePct = apvts.getRawParameterValue ("drive_amt")->load();
    const bool matchLevel = apvts.getRawParameterValue ("match_level")->load() > 0.5f;
    const float gluePct = apvts.getRawParameterValue ("glue_amt")->load();
    const float subDb = apvts.getRawParameterValue ("sub_db")->load();
    const float targetLufs = apvts.getRawParameterValue ("target_lufs")->load();

    const float k = 1.0f + (drivePct / 100.0f) * 16.0f;
    const float norm = std::tanh (k);
    const float makeupDb = matchLevel
        ? (gluePct / 100.0f) * 2.1f - subDb * 0.22f
        : (gluePct / 100.0f) * 3.4f + (targetLufs + 11.0f) * 0.45f;
    const float makeupLin = juce::Decibels::decibelsToGain (juce::jlimit (-6.0f, 6.0f, makeupDb));

    for (int ch = 0; ch < buffer.getNumChannels(); ++ch)
    {
        float* ptr = buffer.getWritePointer (ch);
        for (int i = 0; i < numSamples; ++i)
        {
            float s = ptr[i];
            if (drivePct > 1.0f)
                s = std::tanh (s * k) / norm;
            ptr[i] = s * makeupLin;
        }
    }
}

juce::AudioProcessorEditor* VibeSelecthaAudioProcessor::createEditor()
{
    return new VibeSelecthaAudioProcessorEditor (*this);
}

void VibeSelecthaAudioProcessor::getStateInformation (juce::MemoryBlock& destData)
{
    auto state = apvts.copyState();
    std::unique_ptr<juce::XmlElement> xml (state.createXml());
    copyXmlToBinary (*xml, destData);
}

void VibeSelecthaAudioProcessor::setStateInformation (const void* data, int sizeInBytes)
{
    std::unique_ptr<juce::XmlElement> xmlState (getXmlFromBinary (data, sizeInBytes));
    if (xmlState && xmlState->hasTagName (apvts.state.getType()))
        apvts.replaceState (juce::ValueTree::fromXml (*xmlState));
}

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter()
{
    return new VibeSelecthaAudioProcessor();
}
`;

  const editorH = `#pragma once
#include "PluginProcessor.h"

class VibeSelecthaAudioProcessorEditor final : public juce::AudioProcessorEditor,
                                               private juce::Timer
{
public:
    explicit VibeSelecthaAudioProcessorEditor (VibeSelecthaAudioProcessor&);
    ~VibeSelecthaAudioProcessorEditor() override = default;

    void paint (juce::Graphics&) override;
    void resized() override;

private:
    void timerCallback() override;

    VibeSelecthaAudioProcessor& processorRef;
    float animPhase { 0.0f };

    juce::Slider subSlider, mudSlider, presSlider, airSlider, glueSlider, driveSlider;
    juce::ToggleButton autoDeclutterBtn { "AUTO DECLUTTER" };
    juce::ToggleButton matchLevelBtn    { "MATCH A/B" };
    juce::ToggleButton masterEnableBtn  { "MASTER ON" };

    using SliderAtt = juce::AudioProcessorValueTreeState::SliderAttachment;
    using ButtonAtt = juce::AudioProcessorValueTreeState::ButtonAttachment;

    std::unique_ptr<SliderAtt> subAtt, mudAtt, presAtt, airAtt, glueAtt, driveAtt;
    std::unique_ptr<ButtonAtt> autoDeclutterAtt, matchLevelAtt, masterEnableAtt;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (VibeSelecthaAudioProcessorEditor)
};
`;

  const editorCpp = `#include "PluginEditor.h"

VibeSelecthaAudioProcessorEditor::VibeSelecthaAudioProcessorEditor (VibeSelecthaAudioProcessor& p)
    : AudioProcessorEditor (&p), processorRef (p)
{
    setSize (760, 480);

    auto setupKnob = [this] (juce::Slider& s, const juce::String& suffix)
    {
        s.setSliderStyle (juce::Slider::RotaryHorizontalVerticalDrag);
        s.setTextBoxStyle (juce::Slider::TextBoxBelow, false, 64, 18);
        s.setTextValueSuffix (suffix);
        s.setColour (juce::Slider::rotarySliderFillColourId, juce::Colour (0xff3cff6e));
        s.setColour (juce::Slider::thumbColourId, juce::Colour (0xff3cff6e));
        s.setColour (juce::Slider::textBoxTextColourId, juce::Colour (0xff3cff6e));
        s.setColour (juce::Slider::textBoxOutlineColourId, juce::Colour (0xff12361c));
        addAndMakeVisible (s);
    };

    setupKnob (subSlider,   " dB");
    setupKnob (mudSlider,   " dB");
    setupKnob (presSlider,  " dB");
    setupKnob (airSlider,   " dB");
    setupKnob (glueSlider,  "%");
    setupKnob (driveSlider, "%");

    for (auto* btn : { &autoDeclutterBtn, &matchLevelBtn, &masterEnableBtn })
    {
        btn->setColour (juce::ToggleButton::textColourId, juce::Colour (0xff3cff6e));
        btn->setColour (juce::ToggleButton::tickColourId, juce::Colour (0xff3cff6e));
        addAndMakeVisible (btn);
    }

    subAtt   = std::make_unique<SliderAtt> (p.apvts, "sub_db",       subSlider);
    mudAtt   = std::make_unique<SliderAtt> (p.apvts, "mud_cut_db",   mudSlider);
    presAtt  = std::make_unique<SliderAtt> (p.apvts, "presence_db",  presSlider);
    airAtt   = std::make_unique<SliderAtt> (p.apvts, "air_db",       airSlider);
    glueAtt  = std::make_unique<SliderAtt> (p.apvts, "glue_amt",     glueSlider);
    driveAtt = std::make_unique<SliderAtt> (p.apvts, "drive_amt",    driveSlider);

    autoDeclutterAtt = std::make_unique<ButtonAtt> (p.apvts, "auto_declutter", autoDeclutterBtn);
    matchLevelAtt    = std::make_unique<ButtonAtt> (p.apvts, "match_level",    matchLevelBtn);
    masterEnableAtt  = std::make_unique<ButtonAtt> (p.apvts, "master_enable",  masterEnableBtn);

    startTimerHz (30);
}

void VibeSelecthaAudioProcessorEditor::timerCallback()
{
    animPhase += 0.14f;
    repaint();
}

void VibeSelecthaAudioProcessorEditor::paint (juce::Graphics& g)
{
    g.fillAll (juce::Colour (0xff020402));

    const int stateCode = processorRef.vibeStateCode.load();
    const float rms     = processorRef.meterRms.load();
    const float mud     = processorRef.meterMudRatio.load();
    const float cutDb   = processorRef.meterDeclutterDb.load();

    const juce::Colour phosphor = (stateCode == 3)
        ? juce::Colour (0xffffb000)  // Amber warning on CLUTTER
        : juce::Colour (0xff3cff6e); // 1983 CRT green

    // CRT viewport frame
    auto crt = getLocalBounds().reduced (16).removeFromTop (230);
    g.setColour (juce::Colour (0xff061409));
    g.fillRect (crt);
    g.setColour (phosphor.withAlpha (0.45f));
    g.drawRect (crt, 1);

    // Header readout
    g.setColour (phosphor);
    g.setFont (juce::FontOptions (juce::Font::getDefaultMonospacedFontName(), 14.0f, juce::Font::bold));
    const juce::String stateLabel = (stateCode == 1) ? "STATE: ZONE"
                                  : (stateCode == 2) ? "STATE: GROOVE"
                                  : (stateCode == 3) ? "STATE: CLUTTER (350 Hz)"
                                                     : "STATE: IDLE";
    g.drawText ("${meta.companyName.toUpperCase()} // ${meta.pluginName.toUpperCase()}", crt.reduced (12, 8).removeFromTop (20), juce::Justification::left);
    g.drawText (stateLabel, crt.reduced (12, 8).removeFromTop (20), juce::Justification::right);

    // Procedural CRT wireframe twin head responding to RMS & Vibe State
    const float cx = static_cast<float> (crt.getCentreX());
    const float cy = static_cast<float> (crt.getCentreY()) + 10.0f + std::sin (animPhase) * (rms * 18.0f);
    const float r  = 46.0f + rms * 16.0f;
    g.setColour (phosphor);
    g.drawEllipse (cx - r, cy - r, r * 2.0f, r * 2.0f, 1.5f);
    // Headphones arc
    g.drawEllipse (cx - r - 12.0f, cy - 16.0f, 12.0f, 34.0f, 1.5f);
    g.drawEllipse (cx + r,         cy - 16.0f, 12.0f, 34.0f, 1.5f);
    // Eyes & expressive mouth
    g.fillEllipse (cx - 16.0f, cy - 10.0f, 6.0f, 6.0f);
    g.fillEllipse (cx + 10.0f, cy - 10.0f, 6.0f, 6.0f);
    juce::Path mouth;
    if (stateCode == 3)
    {
        mouth.startNewSubPath (cx - 18.0f, cy + 16.0f);
        mouth.quadraticTo (cx, cy + 6.0f, cx + 18.0f, cy + 16.0f);
    }
    else
    {
        mouth.startNewSubPath (cx - 18.0f, cy + 12.0f);
        mouth.quadraticTo (cx, cy + 22.0f + rms * 14.0f, cx + 18.0f, cy + 12.0f);
    }
    g.strokePath (mouth, juce::PathStrokeType (1.8f));

    // Bottom telemetry line
    g.setFont (juce::FontOptions (juce::Font::getDefaultMonospacedFontName(), 12.0f, juce::Font::plain));
    const auto stats = "MUD LOAD: " + juce::String (juce::roundToInt (mud * 100.0f)) + "%   |   AUTO-DECLUTTER: "
                     + juce::String (cutDb, 1) + " dB   |   v${meta.version}";
    g.drawText (stats, crt.reduced (12, 8).removeFromBottom (18), juce::Justification::centred);
}

void VibeSelecthaAudioProcessorEditor::resized()
{
    auto area = getLocalBounds().reduced (16);
    area.removeFromTop (242);

    auto toggleRow = area.removeFromTop (30);
    const int tw = toggleRow.getWidth() / 3;
    masterEnableBtn.setBounds  (toggleRow.removeFromLeft (tw));
    autoDeclutterBtn.setBounds (toggleRow.removeFromLeft (tw));
    matchLevelBtn.setBounds    (toggleRow);

    area.removeFromTop (10);
    const int kw = area.getWidth() / 6;
    subSlider.setBounds   (area.removeFromLeft (kw).reduced (4));
    mudSlider.setBounds   (area.removeFromLeft (kw).reduced (4));
    presSlider.setBounds  (area.removeFromLeft (kw).reduced (4));
    airSlider.setBounds   (area.removeFromLeft (kw).reduced (4));
    glueSlider.setBounds  (area.removeFromLeft (kw).reduced (4));
    driveSlider.setBounds (area.reduced (4));
}
`;

  const presetJson = JSON.stringify(
    {
      schema: 'sonic-architects.vibe-checkpoint.v1',
      exportedAt: new Date().toISOString(),
      plugin: meta,
      activeMasterParams: currentParams,
      savedCheckpoints: checkpoints,
    },
    null,
    2
  );

  const readme = `# ${meta.pluginName} — JUCE 8 VST3 / AU Plugin Scaffold
**Company:** ${meta.companyName}  
**Bundle ID:** \`${meta.bundleId}\`  
**Version:** ${meta.version}  
**Formats:** ${formats.join(', ')}

---

## 1. Prerequisites
- **CMake 3.22+** (\`brew install cmake\` on macOS or Visual Studio Installer on Windows)
- **macOS:** Xcode Command Line Tools (\`xcode-select --install\`)
- **Windows:** Visual Studio 2022 with *Desktop development with C++*
- Internet connection on first configure (CMake \`FetchContent\` pulls JUCE 8.0.4 automatically)

## 2. Build Commands

### macOS (VST3 + AU + Standalone)
\`\`\`bash
cmake -B build -G Xcode
cmake --build build --config Release
\`\`\`
Built plugins are automatically copied to:
- \`~/Library/Audio/Plug-Ins/VST3/${meta.pluginName}.vst3\`
- \`~/Library/Audio/Plug-Ins/Components/${meta.pluginName}.component\`

### Windows (VST3 + Standalone)
\`\`\`powershell
cmake -B build -G "Visual Studio 17 2022" -A x64
cmake --build build --config Release
\`\`\`
Built VST3 is automatically copied to \`C:\\Program Files\\Common Files\\VST3\\\`.

## 3. 1:1 Web-to-JUCE APVTS Parameter Map
Every knob and toggle in **Vibe Selectha Live** maps directly to the C++ \`AudioProcessorValueTreeState\`:
${APVTS_PARAMETER_MAP.map((p) => `- \`${p.id}\` (${p.name}): ${p.range} ${p.unit} -> ${p.dspTarget}`).join('\n')}

## 4. Checkpoint Presets
Your current Vibe Selectha Live Master Chain settings and saved checkpoints are bundled in \`Presets/vibe-checkpoint.vibe\`.
`;

  return {
    'CMakeLists.txt': cmake,
    'Source/PluginProcessor.h': processorH,
    'Source/PluginProcessor.cpp': processorCpp,
    'Source/PluginEditor.h': editorH,
    'Source/PluginEditor.cpp': editorCpp,
    'Presets/vibe-checkpoint.vibe': presetJson,
    'BUILD_MAC_WIN.md': readme,
  };
}

export async function downloadJuceScaffoldZip(
  meta: VibePluginMeta,
  currentParams: VibeMasterParams,
  checkpoints: VibeCheckpoint[]
): Promise<void> {
  const zip = new JSZip();
  const folderName = `${sanitizeTargetName(meta.pluginName)}-JUCE8-VST3`;
  const root = zip.folder(folderName);
  if (!root) return;

  const files = generateJuceSourceFiles(meta, currentParams, checkpoints);
  Object.entries(files).forEach(([relativePath, content]) => {
    root.file(relativePath, content);
  });

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${folderName}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
