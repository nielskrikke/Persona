import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import Markdown from 'react-markdown';
import { Sparkles, Plus, X, Maximize, Search, Info, Heart, Skull, AlertOctagon, ChevronDown } from 'lucide-react';
import { CharacterState, ABILITY_NAMES, ABILITY_LABELS, RollResult, AbilityName, SpellDetail, InventoryItem, Currency, RuleEntry, CreatureDetail, EldritchCannonDetail, SteelDefenderDetail, EquipmentDetail, ItemModifier, DiceCustomizationOptions } from '../../types';
import { calculateModifier, formatModifier, calculateProficiency, SKILL_LIST, getSpellSlots, getSpellDamageString, isSpell, getEffectiveAbilities, getSpellsKnownCount, getSpellAbilityForClass, getResourceDefinitions, mergeSpellSlotCurrents, hasUiWidget, getClassWithUiWidget, resolveDamageFormula, appendMinDie, getWeaponMasteryData, getSpellCastLevel, calculateMaxHp, formatResourceName, getWildShapeRules, canCastSpellInWildShape, getSubclassLabel, getCasterProfileFor } from '../../utils/rules';
import { rollDice } from '../../utils/dice';
import CreatureManagerModal from './Modals/CreatureManagerModal';
import { WIDGET_LABELS, DEFAULT_LAYOUT, STANDARD_CONDITIONS, STANDARD_ACTIONS, STATIC_RULES, WIDGET_BG, MANEUVER_DESCRIPTIONS } from '../../data/constants';
import { Library, fetchEquipment, fetchEquipmentDetail, hydrateGrantedSpells } from '../../data/index';
import DiceRoller3D, { DiceBoxRollRequest } from './Shared/DiceRoller3D';
import LayOnHandsWidget from './Shared/LayOnHandsWidget';
import FontOfMagicWidget from './Shared/FontOfMagicWidget';
import DragonWingsWidget from './Shared/DragonWingsWidget';
import MagicalCunningWidget from './Shared/MagicalCunningWidget';
import { DiceBoxGroupResult } from '@3d-dice/dice-box';
import { parseRollFormula, evaluateParsedFormula, evaluateFallbackRoll, ParsedRollFormula } from '../../utils/diceNotation';
import { saveCharacterToDb, addPartyRoll, loadPartyInventory, savePartyInventory } from '../../services/supabase';

import { HeaderStatBox, SquareStatBox } from './Widgets/StatBoxes';
import { RollHistory } from './Widgets/RollHistory';
import { DiceTray } from './Widgets/DiceTray';
import ManageCharacterModal from './Modals/ManageCharacterModal';
import HealthManagerModal from './Modals/HealthManagerModal';
import ShortRestModal from './Modals/ShortRestModal';
import CustomActionModal from './Modals/CustomActionModal';
import ItemSearchModal from '../Builder/ItemSearchModal';
import ItemCustomizationModal from './Modals/ItemCustomizationModal';
import ItemCustomizeModal from './Modals/ItemCustomizeModal';
import { mergeInventoryItem } from '../../utils/itemInstances';
import { reconcileArtificerLayout } from '../../utils/artificer';
import { getClassProficiencies, isToolProficiency } from '../../utils/multiclass';
import { fetchAllSpells } from '../../data/index';
import { getItemWidgets, storedSpellLevels } from '../../utils/itemWidgets';
import LayoutManagerModal from './Modals/LayoutManagerModal';
import CustomSpellModal from './Modals/CustomSpellModal';
import DiceCustomizerModal from './Modals/DiceCustomizerModal';
import ConcentrationCheckModal from './Modals/ConcentrationCheckModal';
import CreatureStatBlockModal from './Modals/CreatureStatBlockModal';
import EldritchCannonModal from './Modals/EldritchCannonModal';
import SteelDefenderModal from './Modals/SteelDefenderModal';
import CardOptionsModal from './Modals/CardOptionsModal';
import CompanionStatBlockModal from './Modals/CompanionStatBlockModal';
import DetailSidePanel from './SidePanels/DetailSidePanel';
import HomebrewManagerModal from '../Dashboard/HomebrewManagerModal';
import SpellManagerModal from './Modals/SpellManagerModal';
import RollContextMenu from './Shared/RollContextMenu';

// Tab Components
import ActionsTab from './Tabs/ActionsTab';
import ErrorBoundary from '../ErrorBoundary';
import SpellsTab from './Tabs/SpellsTab';
import InventoryTab from './Tabs/InventoryTab';
import FeaturesTab from './Tabs/FeaturesTab';
import RulesTab from './Tabs/RulesTab';
import LogTab from './Tabs/LogTab';
import StatsTab from './Tabs/StatsTab';
import ChoicesTab from './Tabs/ChoicesTab';

const HeroicD20Icon: React.FC<{ active?: boolean }> = ({ active = false }) => (
    <span
        aria-hidden="true"
        className={`block w-[27px] h-[27px] lg:w-[31px] lg:h-[31px] transition-colors ${active ? 'bg-dnd-gold' : 'bg-gray-500 group-hover:bg-gray-400'}`}
        style={{
            WebkitMaskImage: 'url(/d20-inspiration.png)',
            maskImage: 'url(/d20-inspiration.png)',
            WebkitMaskSize: 'contain',
            maskSize: 'contain',
            WebkitMaskRepeat: 'no-repeat',
            maskRepeat: 'no-repeat',
            WebkitMaskPosition: 'center',
            maskPosition: 'center',
        }}
    />
);

const cleanProficiencyName = (name: string) => {
    if (!name) return '';
    return name.replace(/^(Skill|Musical Instrument|Gaming Set|Tool|Armor|Weapon|Other):\s*/i, '')
               .replace(/-/g, ' ')
               .split(' ')
               .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
               .join(' ')
               .trim();
};

const getTextString = (val: any): string => {
    if (!val) return '';
    if (typeof val === 'string') return val;
    if (Array.isArray(val)) return val.map(getTextString).join(' ');
    if (typeof val === 'object') return JSON.stringify(val);
    return String(val);
};

const parseDamageBonus = (val: any): { flat: number; dice: string[] } => {
    if (val === null || val === undefined || val === '') {
        return { flat: 0, dice: [] };
    }
    if (typeof val === 'number') {
        return { flat: isNaN(val) ? 0 : val, dice: [] };
    }
    const str = String(val).trim();
    if (!str) return { flat: 0, dice: [] };

    const diceRegex = /([+-]?\s*\d*d\d+)/gi;
    const diceMatches = (str.match(diceRegex) || []) as string[];
    const dice: string[] = [];

    diceMatches.forEach((m: string) => {
        let clean = m.replace(/\s+/g, '');
        if (clean.startsWith('+')) clean = clean.substring(1);
        if (clean) dice.push(clean);
    });

    const remainingStr = str.replace(diceRegex, ' ');
    const numMatches = (remainingStr.match(/([+-]?\s*\d+)/g) || []) as string[];
    let flat = 0;
    numMatches.forEach((n: string) => {
        const cleanNum = n.replace(/\s+/g, '');
        if (cleanNum && cleanNum !== '+' && cleanNum !== '-') {
            const parsed = parseInt(cleanNum, 10);
            if (!isNaN(parsed)) {
                flat += parsed;
            }
        }
    });

    return { flat, dice };
};

const combineDamageParts = (baseDmg: string, extraFlat: number, extraDice: string[]): string => {
    if (!baseDmg || baseDmg === 'None' || baseDmg === '0') {
        if (extraDice.length === 0 && extraFlat === 0) return '0';
        if (extraDice.length === 0) return `${extraFlat}`;
        const diceStr = extraDice.join(' + ');
        return extraFlat !== 0 ? `${diceStr} ${formatModifier(extraFlat)}` : diceStr;
    }

    if (baseDmg === 'See Desc') {
        if (extraDice.length === 0 && extraFlat === 0) return 'See Desc';
        const diceStr = extraDice.length > 0 ? ` + ${extraDice.join(' + ')}` : '';
        const flatStr = extraFlat !== 0 ? ` ${formatModifier(extraFlat)}` : '';
        return `See Desc${diceStr}${flatStr}`;
    }

    const parsedBase = parseDamageBonus(baseDmg);
    const allDice = [...parsedBase.dice, ...extraDice];
    const totalFlat = parsedBase.flat + extraFlat;

    if (allDice.length === 0) {
        return totalFlat !== 0 ? `${totalFlat}` : '0';
    }

    const diceStr = allDice.join(' + ');
    if (totalFlat !== 0) {
        return `${diceStr} ${formatModifier(totalFlat)}`;
    }
    return diceStr;
};

const getCharacterSpecificRules = (character: CharacterState): RuleEntry[] => {
    const rules: RuleEntry[] = [];
    character.classes.forEach(characterClass => {
        (characterClass.definition as any).rules?.forEach((rule: any) => {
            rules.push({
                name: rule.name,
                category: rule.category || 'Custom',
                desc: Array.isArray(rule.desc) ? rule.desc.join(' ') : (rule.desc || ''),
            });
        });
    });
    return rules;
};

const SavingThrowRow: React.FC<{
    label: string,
    stat: AbilityName,
    isProf: boolean,
    mod: number,
    advantage?: boolean,
    disadvantage?: boolean,
    onRoll: (formula: string, label: string) => void,
    onContextMenu: (e: React.MouseEvent, formula: string, label: string) => void
}> = ({ label, stat, isProf, mod, advantage, disadvantage, onRoll, onContextMenu }) => (
    <div
        className="flex items-center justify-between text-xs p-1 hover:bg-[#2e3036]/50 rounded group"
        onContextMenu={(e) => onContextMenu(e, disadvantage ? `2d20kl1${formatModifier(mod)}` : advantage ? `2d20kh1${formatModifier(mod)}` : `1d20${formatModifier(mod)}`, `${label} Save`)}
    >
        <div className="flex items-center gap-2">
            <div className={`w-2 h-2 rounded-full border ${isProf ? 'bg-dnd-gold border-dnd-gold' : 'border-gray-600'}`}></div>
            <span className="text-gray-300 font-bold flex items-center gap-1 flex-wrap">
                {label}
                {advantage && <span className="text-[8px] bg-gray-800/60 text-gray-500 px-1 rounded border border-gray-700/50">ADV</span>}
                {disadvantage && <span className="text-[8px] bg-red-900/30 text-red-300 px-1 rounded border border-red-900/50">DISADV</span>}
            </span>
        </div>
        <button
            onClick={() => onRoll(disadvantage ? `2d20kl1${formatModifier(mod)}` : advantage ? `2d20kh1${formatModifier(mod)}` : `1d20${formatModifier(mod)}`, `${label} Save`)}
            className="font-mono text-gray-400 hover:text-white hover:underline"
        >
            {formatModifier(mod)}
        </button>
    </div>
);

const SkillRow: React.FC<{
    skill: string,
    stat: AbilityName,
    isProf: boolean,
    isExpertise: boolean,
    mod: number,
    advantage?: boolean,
    disadvantage?: boolean,
    onRoll: (formula: string, label: string) => void,
    onContextMenu: (e: React.MouseEvent, formula: string, label: string) => void
}> = ({ skill, stat, isProf, isExpertise, mod, advantage, disadvantage, onRoll, onContextMenu }) => (
    <div
        className="flex items-center justify-between text-xs p-1 hover:bg-[#2e3036]/50 rounded group cursor-pointer"
        onClick={() => onRoll(disadvantage ? `2d20kl1${formatModifier(mod)}` : advantage ? `2d20kh1${formatModifier(mod)}` : `1d20${formatModifier(mod)}`, `${skill} Check`)}
        onContextMenu={(e) => onContextMenu(e, disadvantage ? `2d20kl1${formatModifier(mod)}` : advantage ? `2d20kh1${formatModifier(mod)}` : `1d20${formatModifier(mod)}`, `${skill} Check`)}
    >
        <div className="flex items-center gap-2">
             <div className={`flex items-center justify-center w-3 h-3`}>
                {isExpertise ? (
                    <div className="w-2 h-2 rotate-45 bg-dnd-gold shadow-[0_0_5px_rgba(201,173,106,0.8)]"></div>
                ) : isProf ? (
                    <div className="w-1.5 h-1.5 rounded-full bg-gray-400"></div>
                ) : (
                    <div className="w-1 h-1 rounded-full bg-gray-800"></div>
                )}
            </div>
            <span className={`text-gray-300 flex items-center gap-1 flex-wrap ${isExpertise ? 'text-dnd-gold font-bold' : ''}`}>
                {skill} <span className="text-[9px] text-gray-600 ml-1">({stat.toUpperCase()})</span>
                {advantage && <span className="text-[8px] bg-gray-800/60 text-gray-500 px-1 rounded border border-gray-700/50">ADV</span>}
                {disadvantage && <span className="text-[8px] bg-red-900/30 text-red-300 px-1 rounded border border-red-900/50">DISADV</span>}
                {disadvantage && <span className="text-[8px] bg-red-900/30 text-red-300 px-1 rounded border border-red-900/50">DISADV</span>}
            </span>
        </div>
        <span className={`font-mono ${isProf ? 'text-white font-bold' : 'text-gray-500'}`}>{formatModifier(mod)}</span>
    </div>
);

const hexToRgb = (hex: string) => {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? `${parseInt(result[1], 16)} ${parseInt(result[2], 16)} ${parseInt(result[3], 16)}` : null;
};

interface CharacterSheetProps {
    character: CharacterState;
    currentUser?: any;
    onOpenVault: () => void;
    onCharacterChange?: (character: CharacterState) => void;
}

const splitResourceLabel = (name: string): { title: string; subtitle: string } => {
    let title = String(name || '').trim();
    const colon = title.indexOf(':');
    if (colon > 0) {
        // Item-bound resources use "Item (source): Resource" — the resource is
        // the actionable thing, so it belongs in the heading.
        let source = title.slice(0, colon).trim();
        const resource = title.slice(colon + 1).trim();
        const details: string[] = [];
        const parenthetical = source.match(/\(([^)]+)\)/);
        if (parenthetical) {
            details.push(parenthetical[1].trim());
            source = source.replace(/\s*\([^)]+\)\s*/, ' ').trim();
        }
        return { title: resource || source, subtitle: [source, ...details].filter(Boolean).join(' • ') };
    }
    const details: string[] = [];
    const parenthetical = title.match(/\(([^)]+)\)/);
    if (parenthetical) {
        details.push(parenthetical[1].trim());
        title = title.replace(/\s*\([^)]+\)\s*/, ' ').trim();
    }
    return { title, subtitle: details.filter(Boolean).join(' • ') };
};

const getEntityId = (entity: any) => entity.id || entity.index;

export const CharacterSheet: React.FC<CharacterSheetProps> = ({ character: initialCharacter, currentUser, onOpenVault, onCharacterChange }) => {
    const [character, setCharacter] = useState<CharacterState>(() => {
        const isImported = !!initialCharacter.spellSlots && Object.keys(initialCharacter.spellSlots).length > 0 && initialCharacter.classFeatures?.length > 0;
        if (isImported) {
             return {
                 ...initialCharacter,
                 favorites: initialCharacter.favorites || [],
                 contacts: initialCharacter.contacts || [],
                 quests: Array.isArray(initialCharacter.quests) ? initialCharacter.quests : [],
                 customCreatures: initialCharacter.customCreatures || [],
                 creatures: initialCharacter.creatures || [],
                 activeWildShape: initialCharacter.activeWildShape ? (
                     ('creature' in initialCharacter.activeWildShape) ? initialCharacter.activeWildShape : { creature: initialCharacter.activeWildShape as any, currentHp: (initialCharacter.activeWildShape as any).hp || 0, maxHp: (initialCharacter.activeWildShape as any).hp || 0 }
                 ) : null,
                 activeFamiliar: initialCharacter.activeFamiliar ? (
                     ('creature' in initialCharacter.activeFamiliar) ? initialCharacter.activeFamiliar : { creature: initialCharacter.activeFamiliar as any, currentHp: (initialCharacter.activeFamiliar as any).hp || 0, maxHp: (initialCharacter.activeFamiliar as any).hp || 0 }
                 ) : null,
                 activePolymorph: initialCharacter.activePolymorph ? (
                     ('creature' in initialCharacter.activePolymorph) ? initialCharacter.activePolymorph : { creature: initialCharacter.activePolymorph as any, currentHp: (initialCharacter.activePolymorph as any).hp || 0, maxHp: (initialCharacter.activePolymorph as any).hp || 0 }
                 ) : null,
                 activeEldritchCannon: initialCharacter.activeEldritchCannon || null,
                 eldritchCannonFreebieUsed: initialCharacter.eldritchCannonFreebieUsed || false,
                 activeSteelDefender: initialCharacter.activeSteelDefender || null,
                 featureUsage: (() => {
                     const definitions = getResourceDefinitions(initialCharacter);
                     const next: any = { ...(initialCharacter.featureUsage || {}) };
                     Object.keys(next).forEach(key => { if (/^eternal cards$/i.test(key)) delete next[key]; });
                     definitions.forEach(resource => {
                         const existing = next[resource.name];
                         if (existing) next[resource.name] = { ...existing, max: resource.max, current: Math.min(resource.max, Number(existing.current ?? resource.max)) };
                         else next[resource.name] = { max: resource.max, current: resource.max, reset: resource.reset, source: resource.source };
                     });
                     return next;
                 })(),
                 show3DDice: initialCharacter.show3DDice !== false,
                 diceEffect: initialCharacter.diceEffect || 'standard',
                 backgroundColor: initialCharacter.backgroundColor || '#151515'
             };
        }
        const slots = getSpellSlots(initialCharacter.classes);
        const initialFeatures: any = {};
        getResourceDefinitions(initialCharacter).forEach(resource => {
            initialFeatures[resource.name] = { max: resource.max, current: Math.min(resource.max, Number(initialCharacter.featureUsage?.[resource.name]?.current ?? resource.max)), reset: resource.reset, source: resource.source, itemId: resource.itemId, sourceType: resource.sourceType };
        });
        const inventory = initialCharacter.inventory && initialCharacter.inventory.length > 0 ? initialCharacter.inventory : initialCharacter.equipment.map((item, i) => ({ id: `init-${i}`, name: item, quantity: 1, weight: 5, equipped: true, attuned: false }));
        return {
            ...initialCharacter,
            inventory: inventory,
            currency: initialCharacter.currency || { cp: 0, sp: 0, ep: 0, gp: 15, pp: 0 },
            spellSlots: slots,
            featureUsage: initialFeatures,
            hitDiceUsage: {},
            classFeatures: initialCharacter.classFeatures || [],
            xp: 0,
            customActions: initialCharacter.customActions || [],
            fontScale: initialCharacter.fontScale || 1.0,
            quests: [],
            contacts: [],
            expertise: initialCharacter.expertise || [],
            customCreatures: [],
            familiars: [],
            activeWildShape: null,
            activeFamiliar: null,
            activePolymorph: null,
            activeEldritchCannon: null,
            eldritchCannonFreebieUsed: false,
            activeSteelDefender: null,
            layout: reconcileArtificerLayout(initialCharacter),
            favorites: initialCharacter.favorites || [],
            backgroundImageUrl: initialCharacter.backgroundImageUrl || '',
            backgroundColor: initialCharacter.backgroundColor || '#151515',
            themeColor: initialCharacter.themeColor || '',
            themeColorSecondary: initialCharacter.themeColorSecondary || '',
            diceColor: initialCharacter.diceColor || '',
            diceEffect: initialCharacter.diceEffect || 'standard',
            show3DDice: initialCharacter.show3DDice !== false
        };
    });

    useEffect(() => {
        let cancelled = false;
        hydrateGrantedSpells(character).then(next => {
            if (cancelled) return;
            if (JSON.stringify((next.spells || []).map((s: any) => s.index).sort()) !== JSON.stringify((character.spells || []).map((s: any) => s.index).sort())) {
                setCharacter(prev => ({ ...prev, spells: next.spells }));
            }
        }).catch(() => {});
        return () => { cancelled = true; };
    }, [character.choices, character.classes]);

    useEffect(() => {
        onCharacterChange?.(character);
    }, [character, onCharacterChange]);

    const [saving, setSaving] = useState(false);
    const saveTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastSavedState = useRef<string>(JSON.stringify(character));
    const initialLoadRef = useRef(true);

    useEffect(() => {
        const settleTimer = setTimeout(() => { initialLoadRef.current = false; }, 2500);
        return () => clearTimeout(settleTimer);
    }, []);

    useEffect(() => {
        if (!character.classes?.length) return;
        const computed = calculateMaxHp(character);
        if (computed === character.maxHp) return;
        setCharacter(prev => {
            const next = calculateMaxHp(prev);
            if (next === prev.maxHp) return prev;
            return {
                ...prev,
                maxHp: next,
                currentHp: Math.max(0, Math.min(next, Number(prev.currentHp || 0) + Math.max(0, next - prev.maxHp))),
            };
        });
    }, [character.inventory, character.abilities, character.classes, character.feats, character.race, character.subrace, character.level]);

    useEffect(() => {
        if (saveTimeout.current) clearTimeout(saveTimeout.current);
        const curStateStr = JSON.stringify(character);
        if (curStateStr === lastSavedState.current) return;
        if (initialLoadRef.current) {
            lastSavedState.current = curStateStr;
            return;
        }
        saveTimeout.current = setTimeout(async () => {
             if (currentUser) {
                 setSaving(true);
                 try {
                     const savedData = await saveCharacterToDb(character, currentUser.id);
                     if (savedData && savedData.id && !character.id) {
                         setCharacter(prev => ({ ...prev, id: savedData.id, user_id: savedData.user_id }));
                     }
                     lastSavedState.current = curStateStr;
                 } catch (e) {
                     console.error("Auto-save failed", e);
                 } finally {
                     setSaving(false);
                 }
             }
        }, 2000);
        return () => { if (saveTimeout.current) clearTimeout(saveTimeout.current); };
    }, [character, currentUser]);

    useEffect(() => {
        const root = document.documentElement;
        if (character.themeColor) {
            const rgb = hexToRgb(character.themeColor);
            if (rgb) root.style.setProperty('--color-accent', rgb);
        } else {
            root.style.setProperty('--color-accent', '201 173 106');
        }
        if (character.themeColorSecondary) {
            const rgb = hexToRgb(character.themeColorSecondary);
            if (rgb) root.style.setProperty('--color-accent-secondary', rgb);
        } else {
            root.style.setProperty('--color-accent-secondary', '138 11 11');
        }
    }, [character.themeColor, character.themeColorSecondary]);

    const [activeTab, setActiveTab] = useState<'actions' | 'spells' | 'inventory' | 'features' | 'rules' | 'log' | 'stats' | 'choices'>('actions');
    const [logs, setLogs] = useState<RollResult[]>([]);
    const [rollHistory, setRollHistory] = useState<RollResult[]>([]);
    const [activeConditions, setActiveConditions] = useState<string[]>([]);
    const [visibleRules, setVisualRules] = useState<RuleEntry[]>([]);

    const [showSpellManager, setShowSpellManager] = useState(false);
    const [showHealthManager, setShowHealthManager] = useState(false);
    const [showShortRestModal, setShowShortRestModal] = useState(false);
    const [showLongRestConfirm, setShowLongRestConfirm] = useState(false);
    const [showCustomActionModal, setShowCustomActionModal] = useState(false);
    const [showManageCharacterModal, setShowManageCharacterModal] = useState(false);
    const [showItemSearchModal, setShowItemSearchModal] = useState(false);
    const [itemSearchMode, setItemSearchMode] = useState<'search' | 'custom'>('search');
    const [duplicateItem, setDuplicateItem] = useState<EquipmentDetail | null>(null);
    const [customizingItem, setCustomizingItem] = useState<EquipmentDetail | null>(null);
    const [instanceCustomizingItem, setInstanceCustomizingItem] = useState<InventoryItem | null>(null);
    const [duplicateSpell, setDuplicateSpell] = useState<SpellDetail | null>(null);
    const [showLayoutManager, setShowLayoutManager] = useState(false);
    const [showCustomSpellModal, setShowCustomSpellModal] = useState(false);
    const [showCreatureModal, setShowCreatureModal] = useState(false);
    const [creatureModalMode, setCreatureModalMode] = useState<'wildshape' | 'familiar' | 'polymorph'>('wildshape');
    const [showEldritchCannonModal, setShowEldritchCannonModal] = useState(false);
    const [showSteelDefenderModal, setShowSteelDefenderModal] = useState(false);
    const [showCardOptionsModal, setShowCardOptionsModal] = useState(false);
    const [cardPickChoice, setCardPickChoice] = useState('');
    const [showDrawDialog, setShowDrawDialog] = useState(false);
    const [drawMode, setDrawMode] = useState<'random'|'choose'>('random');
    const [drawGuided, setDrawGuided] = useState(false);
    const [drawGiveAlly, setDrawGiveAlly] = useState(false);
    const [reserveChoice, setReserveChoice] = useState('');
    const [drawOne, setDrawOne] = useState(false);
    const [guidedRolls, setGuidedRolls] = useState<{a:number;b:number;keep:number}[]>([]);
    const [showHomebrewModal, setShowHomebrewModal] = useState(false);
    const [showFullScreenFeatures, setShowFullScreenFeatures] = useState(false);
    const [fullScreenFeaturesSearch, setFullScreenFeaturesSearch] = useState('');
    const [homebrewInitialTab, setHomebrewInitialTab] = useState<'race' | 'class' | 'subclass' | 'background' | 'spell' | 'item' | 'creature' | 'feat' | undefined>(undefined);
    const [homebrewInitialData, setHomebrewInitialData] = useState<any>(null);
    const [viewingFamiliar, setViewingFamiliar] = useState<CreatureDetail | null>(null);
    const [viewingWildShape, setViewingWildShape] = useState<CreatureDetail | null>(null);
    const [viewingCompanion, setViewingCompanion] = useState<any | null>(null);
    const [concentrationCheck, setConcentrationCheck] = useState<{ dc: number; spellName: string } | null>(null);
    const [showAddTracker, setShowAddTracker] = useState(false);
    const trackerPopupRef = useRef<HTMLDivElement>(null);
    const [newTrackerName, setNewTrackerName] = useState('');
    const [newTrackerValue, setNewTrackerValue] = useState('');
    const [newTrackerColor, setNewTrackerColor] = useState('gray');

    const TRACKER_COLORS = [
        { id: 'gray', bg: 'bg-gray-800/60', border: 'border-gray-600', text: 'text-gray-200', dot: 'text-gray-400' },
        { id: 'red', bg: 'bg-red-900/40', border: 'border-red-500', text: 'text-red-100', dot: 'text-red-400' },
        { id: 'blue', bg: 'bg-blue-900/40', border: 'border-blue-500', text: 'text-blue-100', dot: 'text-blue-400' },
        { id: 'green', bg: 'bg-green-900/40', border: 'border-green-500', text: 'text-green-100', dot: 'text-green-400' },
        { id: 'purple', bg: 'bg-purple-900/40', border: 'border-purple-500', text: 'text-purple-100', dot: 'text-purple-400' },
        { id: 'orange', bg: 'bg-orange-900/40', border: 'border-orange-500', text: 'text-orange-100', dot: 'text-orange-400' },
    ];

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (trackerPopupRef.current && !trackerPopupRef.current.contains(event.target as Node)) {
                setShowAddTracker(false);
            }
        };
        if (showAddTracker) {
            document.addEventListener('mousedown', handleClickOutside);
        }
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, [showAddTracker]);
    const [selectedDetail, setSelectedDetail] = useState<any | null>(null);
    const [layout, setLayout] = useState(() => {
        const initial = character.layout || DEFAULT_LAYOUT;
        const seen = new Set<string>();
        return {
            left: (initial.left || []).filter(w => { if (seen.has(w)) return false; seen.add(w); return true; }),
            right: (initial.right || []).filter(w => { if (seen.has(w)) return false; seen.add(w); return true; }),
            mobile: Array.from(new Set(initial.mobile || []))
        };
    });
    useEffect(() => {
        if (!character.layout) return;
        const initial = character.layout;
        const seen = new Set<string>();
        setLayout({
            left: (initial.left || []).filter(w => { if (seen.has(w)) return false; seen.add(w); return true; }),
            right: (initial.right || []).filter(w => { if (seen.has(w)) return false; seen.add(w); return true; }),
            mobile: Array.from(new Set(initial.mobile || [])),
        });
    }, [character.layout]);

    useEffect(() => {
        if (hasUiWidget(character, 'activeCards')) {
            setLayout(prev => {
                const hasLeft = prev.left.includes('activeCards');
                const hasRight = prev.right.includes('activeCards');

                if (hasLeft && hasRight) {
                    // Remove from left, keep in right
                    return {
                        ...prev,
                        left: prev.left.filter(w => w !== 'activeCards'),
                        right: prev.right.filter((v, i, a) => a.indexOf(v) === i)
                    };
                }

                if (hasLeft || hasRight) {
                    // Already in one, just deduplicate within arrays
                    return {
                        ...prev,
                        left: prev.left.filter((v, i, a) => a.indexOf(v) === i),
                        right: prev.right.filter((v, i, a) => a.indexOf(v) === i)
                    };
                }

                return { ...prev, right: ['activeCards', ...prev.right] };
            });
        }
    }, [character.classes.length]);
    // Auto-add polymorph widget to layout when active
    useEffect(() => {
        if (character.activePolymorph) {
            setLayout(prev => {
                const isInLayout = prev.left.includes('polymorph') || prev.right.includes('polymorph');
                if (isInLayout) return prev;

                // Add to right column by default
                return {
                    ...prev,
                    right: ['polymorph', ...prev.right]
                };
            });
        }
    }, [!!character.activePolymorph]);

    // Auto-add wildshape widget to layout when active
    useEffect(() => {
        if (character.activeWildShape) {
            setLayout(prev => {
                const isInLayout = prev.left.includes('wildshape') || prev.right.includes('wildshape');
                if (isInLayout) return prev;

                // Add to right column by default
                return {
                    ...prev,
                    right: ['wildshape', ...prev.right]
                };
            });
        }
    }, [!!character.activeWildShape]);

    // Auto-add familiar widget to layout when active
    useEffect(() => {
        if (character.activeFamiliar) {
            setLayout(prev => {
                const isInLayout = prev.left.includes('familiar') || prev.right.includes('familiar');
                if (isInLayout) return prev;

                // Add to right column by default
                return {
                    ...prev,
                    right: ['familiar', ...prev.right]
                };
            });
        }
    }, [!!character.activeFamiliar]);

    const [isSidePanelPinned, setIsSidePanelPinned] = useState(false);
    const [showMobileMenu, setShowMobileMenu] = useState(false);
    const [showDiceCustomizerModal, setShowDiceCustomizerModal] = useState(false);
    const [rollMenu, setRollMenu] = useState<{x: number, y: number, formula: string, label: string} | null>(null);
    const [current3DRequest, setCurrent3DRequest] = useState<DiceBoxRollRequest | null>(null);
    const [rollQueue, setRollQueue] = useState<Array<{
        id: string;
        formula: string;
        label: string;
        parsed: ParsedRollFormula;
        diceBoxNotation: Array<{ qty: number; sides: number; modifier: number }>;
        color: string;
        customization?: DiceCustomizationOptions;
        timestamp: number;
        onCompleteCallback?: (result: RollResult) => void;
    }>>([]);
    const [activeRollItem, setActiveRollItem] = useState<{
        id: string;
        formula: string;
        label: string;
        parsed: ParsedRollFormula;
        diceBoxNotation: Array<{ qty: number; sides: number; modifier: number }>;
        color: string;
        customization?: DiceCustomizationOptions;
        timestamp: number;
        onCompleteCallback?: (result: RollResult) => void;
    } | null>(null);

    const activeRollItemRef = useRef<typeof activeRollItem>(null);
    useEffect(() => {
        activeRollItemRef.current = activeRollItem;
    }, [activeRollItem]);

    const [allEquipment, setAllEquipment] = useState<EquipmentDetail[]>([]);

    useEffect(() => {
        const loadEquipment = async () => {
            const items = await fetchEquipment(currentUser?.id);
            setAllEquipment(items);
        };
        loadEquipment();
    }, [currentUser?.id]);

    const inventoryEquipKey = (character.inventory || [])
        .map((item: any) => `${item.id}:${item.equipped ? 1 : 0}:${item.attuned ? 1 : 0}:${item.quantity}:${item.customized ? 1 : 0}:${JSON.stringify(item.resources || [])}`)
        .join('|');
    useEffect(() => {
        if (!inventoryEquipKey) return;
        let cancelled = false;
        hydrateGrantedSpells(character).then(hydrated => {
            if (cancelled) return;
            if (JSON.stringify(hydrated.spells) === JSON.stringify(character.spells)) return;
            setCharacter(prev => ({ ...prev, spells: hydrated.spells }));
        });
        return () => { cancelled = true; };
    }, [inventoryEquipKey]);

    // Sync featureUsage with the class/subclass resources from the content library
    useEffect(() => {
        if (!character) return;

        let hasChanges = false;
        const newUsage = { ...character.featureUsage };
        const resources = getResourceDefinitions(character);
        const activeNames = new Set(resources.map(resource => resource.name));

        resources.forEach(resource => {
            const existing = newUsage[resource.name];
            if (!existing || existing.max !== resource.max || existing.itemId !== resource.itemId || existing.reset !== resource.reset || existing.source !== resource.source) {
                newUsage[resource.name] = {
                    max: resource.max,
                    current: existing
                        ? Math.min(resource.max, existing.current + (existing.current >= existing.max ? Math.max(0, resource.max - existing.max) : 0))
                        : resource.max,
                    reset: resource.reset,
                    source: resource.source,
                    itemId: resource.itemId,
                    sourceType: resource.sourceType,
                };
                hasChanges = true;
            }
        });

        Object.keys(newUsage).forEach(key => {
            if (/^mystic arcanum/i.test(key)) {
                delete newUsage[key];
                hasChanges = true;
                return;
            }
            const entry = newUsage[key];
            const ownedItemPrefix = (character.inventory || []).some((item: any) =>
                key.startsWith(`${item.name}: `) || key.startsWith(`${item.name} `)
            );
            const isItemResource = entry?.sourceType === 'item' || Boolean(entry?.itemId) || ownedItemPrefix || /: (Charges?|Uses)$/i.test(key);
            const matchesUnequippedItem = (character.inventory || []).some((item: any) =>
                !item.equipped && (key.startsWith(`${item.name}: `) || key.startsWith(`${item.name} `))
            );
            if ((isItemResource && !activeNames.has(key)) || matchesUnequippedItem) {
                delete newUsage[key];
                hasChanges = true;
            }
        });

        if (hasChanges) {
            setCharacter(prev => ({ ...prev, featureUsage: newUsage }));
        }
    }, [character?.classes, character?.abilities, character?.level, character?.feats, character?.race, character?.subrace, inventoryEquipKey]);

    let prof = calculateProficiency(character.level);

    const activeModifiers = React.useMemo(() => {
        const mods: any[] = [];
        const selectedChoiceOptions = new Set<string>();

        const processEffects = (effects: any[]) => {
            if (!effects) return;
            effects.forEach((e: any) => {
                mods.push(e);
                if ((e.type === 'feature_choice' || e.type === 'proficiency_choice' || e.options) && Array.isArray(e.options)) {
                    e.options.forEach((opt: any) => {
                        const optName = opt.name || opt.item?.name;
                        if (!optName) return;

                        const isSelectedInChoices = character.choices?.some((c: any) => {
                            const val = c.value;
                            if (typeof val === 'string') {
                                return val.toLowerCase() === optName.toLowerCase() || val.toLowerCase().includes(optName.toLowerCase());
                            }
                            if (Array.isArray(val)) {
                                return val.some((v: any) => typeof v === 'string' ? (v.toLowerCase() === optName.toLowerCase() || v.toLowerCase().includes(optName.toLowerCase())) : (v?.name?.toLowerCase() === optName.toLowerCase()));
                            }
                            if (val && typeof val === 'object' && val.name) {
                                return val.name.toLowerCase() === optName.toLowerCase();
                            }
                            return false;
                        });

                        const isSelectedInClassFeatures = character.classFeatures?.some((f: any) => {
                            const fn = f.name.toLowerCase();
                            const on = optName.toLowerCase();
                            return fn === on || fn.endsWith(`: ${on}`) || fn.includes(`(${on})`);
                        });

                        if (isSelectedInChoices || isSelectedInClassFeatures) {
                            selectedChoiceOptions.add(optName.toLowerCase());
                            if (opt.effects && Array.isArray(opt.effects)) {
                                opt.effects.forEach((subE: any) => mods.push(subE));
                            }
                            if (opt.modifiers && Array.isArray(opt.modifiers)) {
                                opt.modifiers.forEach((subM: any) => mods.push(subM));
                            }
                        }
                    });
                }
            });
        };

        // 1. Racial Traits
        if (character.race) {
            const race = character.race as any;
            race.traits?.forEach((trait: any) => {
                if (Array.isArray(trait.effects) && trait.effects.length > 0) processEffects(trait.effects);
                else if (trait.modifiers) trait.modifiers.forEach((m: any) => mods.push(m));
            });
        }

        // 2. Subracial Traits
        if (character.subrace) {
            const subrace = character.subrace as any;
            subrace.traits?.forEach((trait: any) => {
                if (Array.isArray(trait.effects) && trait.effects.length > 0) processEffects(trait.effects);
                else if (trait.modifiers) trait.modifiers.forEach((m: any) => mods.push(m));
            });
        }

        // 3. Class & Subclass Features. A feature may appear both in the
        // class definition and in character.classFeatures; process it once.
        const processedFeatureKeys = new Set<string>();
        const processFeature = (feature: any, sourceKey: string) => {
            const key = feature?.index || `${sourceKey}:${feature?.name || ''}`;
            if (!key || processedFeatureKeys.has(key)) return;
            processedFeatureKeys.add(key);
            if (Array.isArray(feature?.effects) && feature.effects.length > 0) processEffects(feature.effects);
            else if (feature?.modifiers) feature.modifiers.forEach((m: any) => mods.push(m));
        };

        character.classes.forEach(cls => {
            const classFeatures = cls.definition.feature_details || [];
            classFeatures.forEach(f => {
                if (f.level <= cls.level) processFeature(f, cls.definition.index);
            });
            if (cls.subclass) {
                const subFeatures = cls.subclass.feature_details || [];
                subFeatures.forEach(f => {
                    if (f.level <= cls.level) processFeature(f, cls.subclass?.index || cls.definition.index);
                });
            }
        });

        character.classFeatures?.forEach(f => {
            const featureName = String(f.name || '').toLowerCase();
            if (featureName && Array.from(selectedChoiceOptions).some(option =>
                featureName === option || featureName.endsWith(`: ${option}`)
            )) return;
            processFeature(f, f.source || 'feature');
        });

        // Direct choices
        character.choices?.forEach((c: any) => {
            if (c.value && typeof c.value === 'object' && !Array.isArray(c.value)) {
                if (c.value.effects && Array.isArray(c.value.effects)) c.value.effects.forEach((subE: any) => mods.push(subE));
                if (c.value.modifiers && Array.isArray(c.value.modifiers)) c.value.modifiers.forEach((subM: any) => mods.push(subM));
            } else if (Array.isArray(c.value)) {
                c.value.forEach((v: any) => {
                    if (v && typeof v === 'object') {
                        if (v.effects && Array.isArray(v.effects)) v.effects.forEach((subE: any) => mods.push(subE));
                        if (v.modifiers && Array.isArray(v.modifiers)) v.modifiers.forEach((subM: any) => mods.push(subM));
                    }
                });
            }
        });

        // 4. Equipped & Attuned Items
        character.inventory.forEach(item => {
            if (character.activeWildShape && character.wildShapeGearWorks === false) return;
            if (item.equipped && (!item.requires_attunement || item.attuned)) {
                const isWeaponItem = Boolean(item.damage || item.weapon_category);
                (item.modifiers || []).forEach((modifier: any) => {
                    const target = String(modifier.target || modifier.stat || '').toLowerCase();
                    // Weapon-local attack/damage bonuses are applied on that weapon's row.
                    if (isWeaponItem && ['attack', 'damage', 'weapon_attack', 'weapon_damage', 'melee_attack', 'ranged_attack', 'melee_damage', 'ranged_damage'].includes(target)) return;
                    mods.push(modifier);
                });
                const itemEffects = ((item as any).effects || []).filter((effect: any) => {
                    if (!effect) return false;
                    if (effect.scope === 'this_weapon' || effect.requires_toggle || effect.on === 'natural_20' || effect.vs) return false;
                    return true;
                });
                processEffects(itemEffects);
                itemEffects.forEach((effect: any) => {
                    if (effect.toggle && character.activeConditions?.[effect.toggle] && Array.isArray(effect.while_active)) {
                        processEffects(effect.while_active);
                    }
                });
            }
        });

        // 5. Feats
        character.feats?.forEach(feat => {
            if (Array.isArray(feat.effects) && feat.effects.length > 0) processEffects(feat.effects);
            else if (feat.modifiers) feat.modifiers.forEach((m: any) => mods.push(m));
        });

        const mutagenMods: Record<string, any[]> = {
            Potency: [{ type: 'disadvantage', target: 'dex_save' }],
            Celerity: [{ type: 'disadvantage', target: 'wis_save' }],
            Sagacity: [{ type: 'disadvantage', target: 'cha_save' }],
            Embers: [{ type: 'resistance', value: 'Fire' }, { type: 'vulnerability', value: 'Cold' }],
            Gelid: [{ type: 'resistance', value: 'Cold' }, { type: 'vulnerability', value: 'Fire' }],
            Impermeable: [{ type: 'resistance', value: 'Piercing' }, { type: 'vulnerability', value: 'Slashing' }],
            Shielded: [{ type: 'resistance', value: 'Slashing' }, { type: 'vulnerability', value: 'Bludgeoning' }],
            Unbreakable: [{ type: 'resistance', value: 'Bludgeoning' }, { type: 'vulnerability', value: 'Piercing' }],
            Vermillion: [{ type: 'disadvantage', target: 'death_saves' }],
        };
        (character.activeMutagens || []).forEach((name: string) => { (mutagenMods[name] || []).forEach((effect: any) => mods.push(effect)); });
        const cardMods: Record<string, any[]> = {
            'The Magician': [{ type: 'bonus', target: 'spell_attack', value: 2 }, { type: 'bonus', target: 'spell_save_dc', value: 1 }],
            'The Emperor': [{ type: 'bonus', target: 'ac', value: 2 }],
            'The Chariot': [{ type: 'bonus', target: 'speed', value: 10 }],
            Strength: [{ type: 'advantage', target: 'str_save' }, { type: 'advantage', target: 'str_checks' }],
            'The Hanged Man': [{ type: 'resistance', value: 'All' }],
            'The Star': [{ type: 'advantage', target: 'saves' }],
            'The Moon': [{ type: 'sense', sense: 'truesight', value: 60 }],
            Death: [{ type: 'attack_rider', name: 'Death', damage: '4d10', damage_type: 'Necrotic' }],
            'The Sun': [{ type: 'attack_rider', name: 'The Sun', damage: '1d10', damage_type: 'Radiant' }],
        };
        (character.activeCards || []).forEach((card: any) => { (cardMods[card.name] || []).forEach((effect: any) => mods.push(effect)); });
        return mods;
    }, [character]);

    prof += activeModifiers
        .filter((m: any) => (m.type === 'bonus' || m.type === 'stat_bonus') && String(m.target || m.stat || '').toLowerCase() === 'proficiency_bonus')
        .reduce((sum: number, m: any) => sum + Number(m.value || 0), 0);

    const effectiveAbilities = useMemo(() => getEffectiveAbilities(character), [character]);

    const hasPendingChoices = useMemo(() => {
        return character.choices.some(c => !c.optional && (c.value === null || c.value === undefined || (Array.isArray(c.value) && c.value.length === 0)) && c.type !== 'Level Advancement');
    }, [character.choices]);

    const hasPendingSpells = useMemo(() => {
        return character.classes.some(cls => {
            const knownCount = getSpellsKnownCount(cls, effectiveAbilities, character.classFeatures);
            const currentCantrips = character.spells.filter(s => s.level === 0 && s.sourceClassIndex === cls.definition.index).length;
            const currentSpells = character.spells.filter(s => s.level > 0 && s.sourceClassIndex === cls.definition.index).length;

            return (knownCount.cantrips > 0 && currentCantrips < knownCount.cantrips) ||
                   (knownCount.spells > 0 && currentSpells < knownCount.spells);
        });
    }, [character.classes, character.spells, effectiveAbilities]);

    useEffect(() => {
        if (selectedDetail && 'id' in selectedDetail) {
            const latest = character.inventory.find(i => i.id === (selectedDetail as any).id);
            if (latest && JSON.stringify(latest) !== JSON.stringify(selectedDetail)) {
                setSelectedDetail(latest);
            }
        }
    }, [character.inventory, selectedDetail?.id]);

    const getStat = (stat: AbilityName): number => {
        if (character.activeWildShape?.creature && ['str', 'dex', 'con'].includes(stat)) {
            const wildStat = Number((character.activeWildShape.creature as any)[stat]);
            if (Number.isFinite(wildStat)) return wildStat;
        }
        return effectiveAbilities[stat];
    };

    const primaryCaster = character.classes.find(c => !!getSpellAbilityForClass(c)) || character.classes[0];
    const spellAbilityRef = getSpellAbilityForClass(primaryCaster);
    const spellMod = spellAbilityRef ? calculateModifier(getStat(spellAbilityRef)) : 0;

    let extraSpellAttack = 0;
    let extraSpellSave = 0;
    activeModifiers.forEach(m => {
        if (m.type === 'bonus' || m.type === 'stat_bonus') {
            if (m.target === 'spell_attack' || m.stat === 'spell_attack') extraSpellAttack += Number(m.value || 0);
            if (m.target === 'spell_save_dc' || m.stat === 'spell_save_dc' || m.stat === 'spell_save') extraSpellSave += Number(m.value || 0);
        }
    });

    const artificerLevel = Number((character.classes || []).find((cls: any) => cls.definition?.index === 'artificer')?.level || 0);
    const maxAttunements = artificerLevel >= 14 ? 5 : artificerLevel >= 10 ? 4 : 3;
    const [tinkerSlot, setTinkerSlot] = useState(1);
    useEffect(() => {
        fetchAllSpells().then((spells: any[]) => setStoringSpellOptions(spells.filter((spell: any) => {
            const casting = String(spell.casting_time || '').toLowerCase().trim();
            const consumed = Boolean(spell.material?.consumed || spell.materials?.consumed || /consumed/i.test(String(spell.material || '')));
            return Number(spell.level) >= 1 && Number(spell.level) <= 3 && casting === '1 action' && !consumed && (spell.classes || []).some((entry: any) => /artificer/i.test(String(entry.name || entry.index || '')));
        }))).catch(() => {});
    }, []);
    const [tinkerItem, setTinkerItem] = useState('');
    const [defenderHpDelta, setDefenderHpDelta] = useState(5);
    const [houndHpDelta, setHoundHpDelta] = useState(5);
    const [bloodRiteChoice, setBloodRiteChoice] = useState('');
    const [bloodRiteWeapon, setBloodRiteWeapon] = useState('');
    const [brandName, setBrandName] = useState('');
    const [mutagenChoice, setMutagenChoice] = useState('');
    const [storingSpellOptions, setStoringSpellOptions] = useState<any[]>([]);
    const [pendingReplicate, setPendingReplicate] = useState<{ plan: string; oldName: string | null } | null>(null);
    const [pendingBase, setPendingBase] = useState('');
    const [elixirChoice, setElixirChoice] = useState('Healing');
    const innateSorceryActive = character.activeConditions?.['innate-sorcery'] === true;
    const spellAttack = prof + spellMod + extraSpellAttack;
    const handOfDreadCaster = (character.classes || []).some((cls: any) => cls.definition?.index === 'pugilist' && /hand of dread/i.test(String(cls.subclass?.name || '')));
    const handSpellMod = calculateModifier(getStat('con'));
    const effectiveSpellAttack = handOfDreadCaster ? prof + handSpellMod : spellAttack;
    const effectiveSpellSaveBase = handOfDreadCaster ? 8 + prof + handSpellMod : null;
    const spellAttackStr = formatModifier(effectiveSpellAttack);
    const spellSave = 8 + prof + spellMod + extraSpellSave + (innateSorceryActive ? 1 : 0);
    const effectiveSpellSave = effectiveSpellSaveBase ?? spellSave;

    const strMod = calculateModifier(getStat('str'));
    const dexMod = calculateModifier(getStat('dex'));
    const wisMod = calculateModifier(getStat('wis'));
    const intMod = calculateModifier(getStat('int'));
    let extraInitiative = 0;
    activeModifiers.forEach(m => {
        if ((m.type === 'bonus' || m.type === 'stat_bonus') && (m.target === 'initiative' || m.stat === 'initiative')) {
            const raw = m.value ?? m.amount;
            if (m.scaling === 'proficiency' || m.scale === 'proficiency' || raw?.type === 'proficiency') {
                extraInitiative += prof;
            } else if (raw === 'wisMod') {
                extraInitiative += wisMod;
            } else if (raw === 'intMod') {
                extraInitiative += intMod;
            } else {
                extraInitiative += Number(raw || 0) || 0;
            }
        }
    });
    const initAdv = activeModifiers.some(m => m.type === 'advantage' && (m.target === 'initiative' || m.stat === 'initiative'));
    const conMod = calculateModifier(getStat('con'));
    const chaMod = calculateModifier(getStat('cha'));
    const darkAugmentationSaveBonus = (character.classFeatures || []).some((feature: any) => /dark augmentation/i.test(feature.name || '')) ? Math.max(1, intMod) : 0;
    const conSaveBonus = conMod + ((character.classes[0]?.definition.saving_throws || []).some(s => s.index === 'con' || s.name === 'CON') ? prof : 0) + darkAugmentationSaveBonus;

    const checkModifierRule = (
        m: any,
        itemContext?: { isOneHanded?: boolean; isTwoHanded?: boolean; isMeleeWeapon?: boolean; isRangedWeapon?: boolean; versatileDamage?: any; isUnarmed?: boolean; isMelee?: boolean; [key: string]: any }
    ) => {
        const ruleCond = (m.rule || m.condition || m.filter || '').toLowerCase().trim();
        const filterCond = String(m.filter || '').toLowerCase().trim();
        const condList: string[] = Array.isArray(m.conditions) ? m.conditions.map((c: string) => String(c).toLowerCase().trim()) : [];

        if (!ruleCond && condList.length === 0) return true;

        if (m.filter_class) {
            const targetClass = String(m.filter_class).toLowerCase();
            if (!character.classes.some(entry => entry.definition.name.toLowerCase().includes(targetClass) || entry.definition.index.toLowerCase() === targetClass)) return false;
        }
        if (filterCond && !m.rule && !m.condition) {
            const weaponName = String(itemContext?.weaponName || '').toLowerCase();
            const baseName = String(itemContext?.baseItemName || '').toLowerCase();
            if (!weaponName) return false;
            const filters = filterCond.split(',').map((part: string) => part.trim()).filter(Boolean);
            if (!filters.some((part: string) => weaponName.includes(part) || baseName.includes(part))) return false;
        }

        const mechanicalCondition = /armor|shield|weapon|unarmed|melee|ranged|two.hand|one.hand|finesse|dual|no_weapon|not:|wearing|using_shield|concentration|spell/i;
        const narrativeConditions = [ruleCond, ...condList].filter(condition => condition && condition !== filterCond && !mechanicalCondition.test(condition));
        if (narrativeConditions.length > 0 && !narrativeConditions.every(condition => character.activeConditions?.[condition] === true)) {
            return false;
        }

        const equippedItems = character.inventory.filter((i: any) => i.equipped);

        const hasArmorEquipped = equippedItems.some((i: any) => i.armor_class && !(i.armor_category?.toLowerCase().includes('shield') || i.name?.toLowerCase().includes('shield')));
        const hasShieldEquipped = equippedItems.some((i: any) => String(i.armor_category || '').toLowerCase().includes('shield'));

        const heavyArmorEquipped = equippedItems.some((i: any) => i.armor_class && String(i.armor_category || '').toLowerCase().includes('heavy'));
        const mediumArmorEquipped = equippedItems.some((i: any) => i.armor_class && i.armor_category?.toLowerCase().includes('medium'));
        const lightArmorEquipped = equippedItems.some((i: any) => i.armor_class && i.armor_category?.toLowerCase().includes('light'));

        const equippedWeapons = equippedItems.filter((i: any) => i.damage || i.weapon_category || i.equipment_category?.index === 'weapon');
        const hasTwoHandedWeapon = equippedWeapons.some((i: any) => i.properties?.some((p: any) => (typeof p === 'string' ? p : p.name) === 'Two-Handed') || i.wieldedTwoHanded);
        const hasOneHandedWeapon = equippedWeapons.some((i: any) => !i.properties?.some((p: any) => (typeof p === 'string' ? p : p.name) === 'Two-Handed') && !i.wieldedTwoHanded);
        const hasMeleeWeapon = equippedWeapons.some((i: any) => i.weapon_category?.toLowerCase().includes('melee') || i.range === 'Melee' || (!i.range && !i.weapon_category?.toLowerCase().includes('ranged')));
        const hasRangedWeapon = equippedWeapons.some((i: any) => i.weapon_category?.toLowerCase().includes('ranged') || (i.range && i.range !== 'Melee'));
        const hasVersatileWeapon = equippedWeapons.some((i: any) => i.properties?.some((p: any) => (typeof p === 'string' ? p : p.name) === 'Versatile') || i.versatileDamage);
        const hasFinesseWeapon = equippedWeapons.some((i: any) => i.properties?.some((p: any) => (typeof p === 'string' ? p : p.name) === 'Finesse'));
        // Common data conditions used by Unarmored Defense / Unarmored
        // Movement / Roving / Fast Movement.
        if (ruleCond.includes('no_armor') && hasArmorEquipped) return false;
        if (ruleCond.includes('no_shield') && hasShieldEquipped) return false;
        if ((ruleCond.includes('not_heavy_armor') || ruleCond.includes('no_heavy_armor')) && heavyArmorEquipped) return false;

        const isDualWielding = equippedWeapons.length >= 2;
        const isUnarmed = itemContext ? !!itemContext.isUnarmed : (equippedWeapons.length === 0);

        const evalCond = (posKeys: string[], negKeys: string[], ruleMatchStr: string, isTrue: boolean) => {
            const reqPos = condList.some(c => posKeys.includes(c)) || (ruleMatchStr && ruleCond.includes(ruleMatchStr) && !ruleCond.includes(`not ${ruleMatchStr}`) && !ruleCond.includes(`no ${ruleMatchStr}`));
            const reqNeg = condList.some(c => negKeys.includes(c) || posKeys.some(pk => c === `not:${pk}`)) || (ruleMatchStr && (ruleCond.includes(`not ${ruleMatchStr}`) || ruleCond.includes(`no ${ruleMatchStr}`)));

            if (reqPos && !isTrue) return false;
            if (reqNeg && isTrue) return false;
            return true;
        };

        if (!evalCond(['wearing_armor', 'armor'], ['no_armor', 'not:wearing_armor'], 'wearing armor', hasArmorEquipped)) return false;
        if (!evalCond(['heavy_armor', 'wearing_heavy_armor'], ['no_heavy_armor', 'not:heavy_armor', 'not:wearing_heavy_armor'], 'heavy armor', heavyArmorEquipped)) return false;
        if (!evalCond(['medium_armor', 'wearing_medium_armor'], ['not:medium_armor', 'not:wearing_medium_armor'], 'medium armor', mediumArmorEquipped)) return false;
        if (!evalCond(['light_armor', 'wearing_light_armor'], ['not:light_armor', 'not:wearing_light_armor'], 'light armor', lightArmorEquipped)) return false;

        if (!evalCond(['using_shield', 'shield'], ['no_shield', 'not:using_shield'], 'shield', hasShieldEquipped)) return false;

        const isTwoH = itemContext ? !!itemContext.isTwoHanded : hasTwoHandedWeapon;
        if (!evalCond(['two_handed'], ['not:two_handed'], 'two-handed', isTwoH)) return false;

        const isOneH = itemContext ? !!itemContext.isOneHanded : hasOneHandedWeapon;
        if (!evalCond(['one_handed'], ['not:one_handed'], 'one-handed', isOneH)) return false;

        const isMel = itemContext ? !!itemContext.isMeleeWeapon : hasMeleeWeapon;
        if (!evalCond(['melee'], ['not:melee'], 'melee', isMel)) return false;

        const isRan = itemContext ? !!itemContext.isRangedWeapon : hasRangedWeapon;
        if (!evalCond(['ranged'], ['not:ranged'], 'ranged', isRan)) return false;

        const isVer = itemContext ? !!itemContext.versatileDamage : hasVersatileWeapon;
        if (!evalCond(['versatile'], ['not:versatile'], 'versatile', isVer)) return false;

        if (!evalCond(['finesse'], ['not:finesse'], 'finesse', hasFinesseWeapon)) return false;
        if (!evalCond(['dual_wielding'], ['not:dual_wielding'], 'dual wielding', isDualWielding)) return false;
        if (!evalCond(['unarmed', 'unarmed_attack', 'unarmed_strike', 'open_hand'], ['not:unarmed', 'not:unarmed_attack'], 'unarmed', isUnarmed)) return false;
        if (!evalCond(['no_weapon'], ['not:no_weapon'], 'no weapon', equippedWeapons.length === 0)) return false;
        if (!evalCond(['no_shield'], ['not:no_shield'], 'no shield', !hasShieldEquipped)) return false;

        return true;
    };

    const resolveEffectValue = (m: any): number => {
        if (m?.scaling === 'proficiency' || m?.scale === 'proficiency') return prof;
        const raw = m?.value ?? m?.amount;
        if (typeof raw === 'number') return raw;
        if (typeof raw === 'string') {
            const numeric = Number(raw);
            return Number.isFinite(numeric) ? numeric : 0;
        }
        if (raw && typeof raw === 'object') {
            if (raw.type === 'table' && Array.isArray(raw.values)) {
                return Number(raw.values[character.level - 1] || 0);
            }
            if (raw.type === 'level') return character.level * Number(raw.multiplier || 1);
            if (raw.type === 'ability') {
                return Math.max(Number(raw.min ?? 1), calculateModifier(getStat(raw.ability)));
            }
            if (raw.type === 'proficiency') return prof;
        }
        return 0;
    };

    const calculateAC = () => {
        const armor = character.inventory.find(i => i.equipped && i.armor_class && !String(i.armor_category || '').toLowerCase().includes('shield'));
        const shield = character.inventory.find(i => i.equipped && i.armor_class && String(i.armor_category || '').toLowerCase().includes('shield'));
        const hasTwoHandedWeaponEquipped = character.inventory.some(i =>
            i.equipped && (
                i.properties?.some(p => (typeof p === 'string' ? p : p.name) === 'Two-Handed') ||
                i.wieldedTwoHanded
            )
        );

        let baseAC = 10;
        let dexBonus = dexMod;

        // A `set` AC effect is a complete natural-armor base (for example
        // Tortle's 17). It replaces 10 + Dexterity and does not stack with Dex.
        let setAC: number | null = null;
        activeModifiers.forEach(m => {
            if (m.type === 'set' && (m.target === 'ac' || m.stat === 'ac')) {
                if (checkModifierRule(m)) {
                    const value = Number(m.value || 0);
                    setAC = setAC === null ? value : Math.max(setAC, value);
                }
            }
        });

        if (armor && armor.armor_class) {
            baseAC = armor.armor_class.base;
            if (armor.armor_class.dex_bonus) {
                if (armor.armor_class.max_bonus !== null) dexBonus = Math.min(dexBonus, armor.armor_class.max_bonus);
            } else {
                dexBonus = 0;
            }
        } else if (setAC !== null) {
            baseAC = setAC;
            dexBonus = 0;
        } else {
             // Unarmored Defense comes from data effects (stat_bonus_attribute).
             let attrBonus: number | null = null;
             activeModifiers.forEach(m => {
                 if (m.type === 'stat_bonus_attribute' && (m.stat === 'ac' || m.target === 'ac') && m.attribute && !shield) {
                     if (checkModifierRule(m)) {
                         const candidate = calculateModifier(getStat(m.attribute));
                         if (attrBonus === null || candidate > attrBonus) attrBonus = candidate;
                     }
                 }
             });

             if (attrBonus !== null) baseAC += attrBonus;
        }

        let total = baseAC + dexBonus;
        // Shield bonus is ignored if a two-handed weapon is equipped
        if (shield && shield.armor_class && !hasTwoHandedWeaponEquipped) {
            total += shield.armor_class.base;
        }

        // Item/Trait/Feature/Option Bonuses
        activeModifiers.forEach(m => {
            if ((m.type === 'bonus' || m.type === 'stat_bonus') && (m.target === 'ac' || m.stat === 'ac')) {
                if (checkModifierRule(m)) {
                    total += resolveEffectValue(m);
                }
            }
        });

        const hasIronChin = (character.classFeatures || []).some((feature: any) => /iron chin/i.test(feature.name || ''));
        const armorCategory = String(armor?.armor_category || '').toLowerCase();
        const ironChinEligible = hasIronChin && !shield && (!armor || armorCategory.includes('light'));
        if (ironChinEligible) total = Math.max(total, 12 + calculateModifier(getStat('con')));
        return total;
    };

    const getGlobalSaveBonus = () => {
        let bonus = 0;
        activeModifiers.forEach(m => {
            if ((m.type === 'bonus' || m.type === 'stat_bonus') && m.target === 'saves') {
                bonus += resolveEffectValue(m);
            }
        });
        return bonus;
    };

    const getACBreakdown = () => {
        const armor = character.inventory.find(i => i.equipped && i.armor_class && !String(i.armor_category || '').toLowerCase().includes('shield'));
        const shield = character.inventory.find(i => i.equipped && i.armor_class && String(i.armor_category || '').toLowerCase().includes('shield'));

        const breakdown: { label: string, value: number }[] = [];
        let baseAC = 10;
        let dexBonus = dexMod;

        // Check for 'set' AC modifiers (like Natural Armor)
        let setAC = -1;
        let setSource = '';
        activeModifiers.forEach(m => {
            if (m.type === 'set' && m.target === 'ac') {
                if (Number(m.value) > setAC) {
                    setAC = Number(m.value);
                    setSource = 'Natural Armor'; // Or more specific if we had the source name
                }
            }
        });

        if (setAC !== -1) {
            baseAC = setAC;
            breakdown.push({ label: setSource, value: setAC });
        }

        if (armor && armor.armor_class) {
            baseAC = armor.armor_class.base;
            breakdown.push({ label: armor.name, value: baseAC });
            if (armor.armor_class.dex_bonus) {
                if (armor.armor_class.max_bonus !== null) {
                    dexBonus = Math.min(dexBonus, armor.armor_class.max_bonus);
                    breakdown.push({ label: `Dexterity (Max ${armor.armor_class.max_bonus})`, value: dexBonus });
                } else {
                    breakdown.push({ label: 'Dexterity', value: dexBonus });
                }
            } else {
                dexBonus = 0;
                breakdown.push({ label: 'Dexterity (No Bonus)', value: 0 });
            }
        } else {
             if (setAC === -1) breakdown.push({ label: 'Base Unarmored', value: 10 });

             let attrBonus: number | null = null;
             let attrSource = '';
             activeModifiers.forEach(m => {
                 if (m.type === 'stat_bonus_attribute' && (m.stat === 'ac' || m.target === 'ac') && m.attribute) {
                     const val = calculateModifier(getStat(m.attribute));
                     if (attrBonus === null || val > attrBonus) {
                         attrBonus = val;
                         attrSource = `Unarmored Defense (${m.attribute.toUpperCase()})`;
                     }
                 }
             });

             if (setAC === -1 && attrBonus !== null) {
                 breakdown.push({ label: attrSource, value: attrBonus });
             }

             if (setAC === -1) breakdown.push({ label: 'Dexterity', value: dexMod });
        }

        if (shield && shield.armor_class) {
            breakdown.push({ label: shield.name, value: shield.armor_class.base });
        }

        // Item/Trait Bonuses
        activeModifiers.forEach(m => {
            if ((m.type === 'bonus' || m.type === 'stat_bonus') && (m.target === 'ac' || m.stat === 'ac')) {
                if (checkModifierRule(m)) {
                    breakdown.push({ label: m.name || m.source?.name || 'AC Bonus', value: resolveEffectValue(m) });
                }
            }
        });

        return breakdown;
    };

    const calculateSpeed = () => {
        let total = character.race?.speed || 30;

        activeModifiers.forEach(m => {
            const stat = (m.stat || m.target || '').toLowerCase();
            if (stat === 'speed' || stat === 'walk_speed' || stat === 'walking_speed' || stat === 'speed_multiplier') {
                if (checkModifierRule(m)) {
                    if (m.type === 'bonus' || m.type === 'stat_bonus') total += resolveEffectValue(m);
                    else if (m.type === 'set' && stat === 'speed') total = Math.max(total, resolveEffectValue(m));
                    else if (m.type === 'set' || m.type === 'speed_multiplier') total *= Number(m.value || 2);
                }
            }
        });

        const heavyArmorPenalty = (character.inventory || []).some(item => item.equipped
            && /heavy/i.test(String(item.armor_category || ''))
            && Number((item as any).str_minimum || (item as any).strength_requirement || 0) > getStat('str'));
        const hasArmorEquipped = (character.inventory || []).some((item: any) => item.equipped && item.armor_class && !/shield/i.test(String(item.armor_category || '')));
        const hasShieldEquipped = (character.inventory || []).some((item: any) => item.equipped && (/shield/i.test(String(item.name || '')) || /shield/i.test(String(item.armor_category || ''))));
        const monkClass = (character.classes || []).find((entry: any) => /monk/i.test(entry.definition?.index || entry.definition?.name || ''));
        const hasUnarmoredMovement = (character.classFeatures || []).some((feature: any) => /unarmored movement/i.test(feature.name || ''))
            || !!monkClass;
        const monkMovementBonus = hasUnarmoredMovement && !hasArmorEquipped && !hasShieldEquipped
            ? (Number(monkClass?.level || character.level) >= 18 ? 30 : Number(monkClass?.level || character.level) >= 14 ? 25 : Number(monkClass?.level || character.level) >= 10 ? 20 : Number(monkClass?.level || character.level) >= 6 ? 15 : Number(monkClass?.level || character.level) >= 2 ? 10 : 0)
            : 0;
        if (/armorer/i.test(String(character.classes?.[0]?.subclass?.name || '')) && /infiltrator/i.test(String(character.armorModel || ''))) total += 5;
        return Math.max(0, total + monkMovementBonus - (heavyArmorPenalty ? 10 : 0));
    };

    const getSpeedBreakdown = () => {
        const breakdown: { label: string, value: any }[] = [];
        const baseSpeed = character.race?.speed || 30;
        breakdown.push({ label: 'Base Race Speed', value: baseSpeed });

        activeModifiers.forEach(m => {
            const stat = (m.stat || m.target || '').toLowerCase();
            if (stat === 'speed' || stat === 'walk_speed' || stat === 'walking_speed') {
                if (checkModifierRule(m)) {
                    if (m.type === 'bonus' || m.type === 'stat_bonus') breakdown.push({ label: m.name || m.source?.name || 'Bonus', value: formatModifier(resolveEffectValue(m)) });
                    if (m.type === 'set') breakdown.push({ label: m.name || m.source?.name || 'Set', value: resolveEffectValue(m) });
                }
            }
        });
        if ((character.inventory || []).some(item => item.equipped && /heavy/i.test(String(item.armor_category || '')) && Number((item as any).str_minimum || (item as any).strength_requirement || 0) > getStat('str'))) {
            breakdown.push({ label: 'Heavy Armor STR Requirement', value: '-10 ft.' });
        }
        const monkBreakdown = (character.classFeatures || []).some((feature: any) => /unarmored movement/i.test(feature.name || ''));
        const monkArmor = (character.inventory || []).some((item: any) => item.equipped && item.armor_class && !/shield/i.test(String(item.armor_category || '')));
        const monkShield = (character.inventory || []).some((item: any) => item.equipped && /shield/i.test(String(item.name || '') + String(item.armor_category || '')));
        if (monkBreakdown && !monkArmor && !monkShield) {
            const monkLevel = Number((character.classes || []).find((entry: any) => /monk/i.test(entry.definition?.index || ''))?.level || character.level);
            const bonus = monkLevel >= 18 ? 30 : monkLevel >= 14 ? 25 : monkLevel >= 10 ? 20 : monkLevel >= 6 ? 15 : monkLevel >= 2 ? 10 : 0;
            if (bonus > 0) breakdown.push({ label: 'Unarmored Movement', value: `+${bonus} ft.` });
        }

        return breakdown;
    };

    const getSpecialSpeeds = () => {
        const walkingSpeed = calculateSpeed();
        const speeds: { type: string; speed: number; source: string }[] = [];

        const race = character.race as any;
        const subrace = character.subrace as any;

        if (race?.climb_speed || subrace?.climb_speed) {
            const val = race?.climb_speed || subrace?.climb_speed;
            speeds.push({ type: 'Climbing', speed: val === true ? walkingSpeed : Number(val) || walkingSpeed, source: race?.name || 'Race' });
        }
        if (race?.swim_speed || subrace?.swim_speed) {
            const val = race?.swim_speed || subrace?.swim_speed;
            speeds.push({ type: 'Swimming', speed: val === true ? walkingSpeed : Number(val) || walkingSpeed, source: race?.name || 'Race' });
        }
        if (race?.fly_speed || subrace?.fly_speed) {
            const val = race?.fly_speed || subrace?.fly_speed;
            speeds.push({ type: 'Flying', speed: val === true ? walkingSpeed : Number(val) || walkingSpeed, source: race?.name || 'Race' });
        }

        const hasRoving = (character.classFeatures || []).some((feature: any) => /roving/i.test(feature.name || ''));
        const wearingHeavyArmor = (character.inventory || []).some((item: any) => item.equipped && /heavy/i.test(String(item.armor_category || '')));
        if (hasRoving && !wearingHeavyArmor) {
            speeds.push({ type: 'Climbing', speed: walkingSpeed, source: 'Roving' });
            speeds.push({ type: 'Swimming', speed: walkingSpeed, source: 'Roving' });
        }
        if (character.activeConditions?.['dragon-wings'] && (character.classFeatures || []).some((feature: any) => /dragon wings/i.test(feature.name || ''))) {
            speeds.push({ type: 'Flying', speed: 60, source: 'Dragon Wings' });
        }

        activeModifiers.forEach(m => {
            const stat = (m.stat || m.target || '').toLowerCase();
            const isSwim = stat === 'swim_speed' || stat === 'swimming_speed' || stat === 'swim';
            const isClimb = stat === 'climb_speed' || stat === 'climbing_speed' || stat === 'climb';
            const isFly = stat === 'fly_speed' || stat === 'flying_speed' || stat === 'fly';

            if (isSwim || isClimb || isFly) {
                if (checkModifierRule(m)) {
                    let valNum = Number(m.value || 0);
                    if (typeof m.value === 'string' && (m.value.includes('equal') || m.value.includes('speed') || m.value.includes('normal'))) {
                        valNum = walkingSpeed;
                    } else if (valNum === 0) {
                        valNum = walkingSpeed;
                    }
                    const typeLabel = isSwim ? 'Swimming' : isClimb ? 'Climbing' : 'Flying';
                    const existing = speeds.find(s => s.type === typeLabel);
                    if (!existing) {
                        speeds.push({ type: typeLabel, speed: valNum, source: m.name || m.source?.name || 'Feature' });
                    } else {
                        existing.speed = Math.max(existing.speed, valNum);
                    }
                }
            }
        });

        const allTraits = [
            ...(race?.traits || []),
            ...(subrace?.traits || []),
            ...character.classFeatures.filter((feature: any) => !/^Experimental Elixir/i.test(String(feature.name || '')) && !/Hybrid|Predatory Strikes/i.test(String(feature.name || ''))),
            ...(character.feats || [])
        ];
        allTraits.forEach((t: any) => {
            if ((t.effects || []).some((effect: any) => effect.type === 'attack_rider') && !/(unarmed|claw|jaws|talon)/i.test(String(t.name || ''))) return;
            const rawText = getTextString(t.desc) || getTextString(t.description) || getTextString(t.name);
            const text = rawText.toLowerCase();
            const climbMatch = text.match(/climb(?:ing)?\s+speed\s+(?:of\s+)?(\d+)\s*ft/i);
            if (climbMatch && !speeds.some(s => s.type === 'Climbing')) {
                speeds.push({ type: 'Climbing', speed: parseInt(climbMatch[1]), source: t.name || 'Feature' });
            }
            const swimMatch = text.match(/swim(?:ming)?\s+speed\s+(?:of\s+)?(\d+)\s*ft/i);
            if (swimMatch && !speeds.some(s => s.type === 'Swimming')) {
                speeds.push({ type: 'Swimming', speed: parseInt(swimMatch[1]), source: t.name || 'Feature' });
            }
            const flyMatch = text.match(/fly(?:ing)?\s+speed\s+(?:of\s+)?(\d+)\s*ft/i);
            if (flyMatch && !speeds.some(s => s.type === 'Flying')) {
                speeds.push({ type: 'Flying', speed: parseInt(flyMatch[1]), source: t.name || 'Feature' });
            }
        });

        return speeds;
    };

    const wildShapeGearAcBonus = character.activeWildShape
        ? activeModifiers
            .filter((modifier: any) => modifier.type === 'bonus' && String(modifier.target || modifier.stat || '').toLowerCase() === 'ac')
            .reduce((sum: number, modifier: any) => sum + Number(modifier.value || 0), 0)
        : 0;
    const acValue = character.activeWildShape
        ? Number(character.activeWildShape.ac ?? character.activeWildShape.creature.ac) + wildShapeGearAcBonus
        : calculateAC();
    const acBreakdown = getACBreakdown();
    const globalSaveBonus = getGlobalSaveBonus();
    const wildShapeSpeed = character.activeWildShape?.creature?.speed
        ? parseInt(String(character.activeWildShape.creature.speed).match(/\d+/)?.[0] || '0', 10)
        : 0;
    const speed = wildShapeSpeed > 0 ? wildShapeSpeed : calculateSpeed();
    const speedBreakdown = wildShapeSpeed > 0
        ? [{ label: 'Wild Shape Form', value: `${wildShapeSpeed} ft.` }]
        : getSpeedBreakdown();
    const specialSpeeds = getSpecialSpeeds();
    const currentWeight = character.inventory.reduce((sum: number, item) => sum + (item.weight || 0) * (item.quantity || 1), 0);
    const wildShapeSizeMultiplier = /huge/i.test(String(character.activeWildShape?.creature?.size || '')) ? 4 : /large/i.test(String(character.activeWildShape?.creature?.size || '')) ? 2 : 1;
    const hasHerculean = (character.classFeatures || []).some((feature: any) => /herculean/i.test(feature.name || ''));
    const maxWeight = getStat('str') * 15 * wildShapeSizeMultiplier * (hasHerculean ? 2 : 1);

    useEffect(() => {
        if (selectedDetail && 'quantity' in selectedDetail) {
            const updated = character.inventory.find(i => i.id === selectedDetail.id);
            if (updated && (updated.equipped !== selectedDetail.equipped || updated.attuned !== selectedDetail.attuned || updated.quantity !== selectedDetail.quantity)) {
                setSelectedDetail(updated);
            }
        }
    }, [character.inventory, selectedDetail]);

    useEffect(() => { setVisualRules([...STATIC_RULES, ...getCharacterSpecificRules(character)]); }, [character]);

    const finalizeRoll = useCallback((result: RollResult) => {
        setLogs(prev => [...prev, result]);
        setRollHistory(prev => [result, ...prev].slice(0, 50));
        if (character.campaign_id) {
            addPartyRoll(character.campaign_id, {
                id: `roll-${result.timestamp}-${Math.random().toString(36).substring(2,6)}`,
                campaign_id: character.campaign_id,
                character_id: character.id || '',
                character_name: character.name || 'Hero',
                formula: result.formula,
                die: result.die,
                rolls: result.rolls,
                modifier: result.modifier,
                total: result.total,
                isCrit: result.isCrit,
                isFail: result.isFail,
                label: result.label,
                timestamp: result.timestamp
            }).catch(console.error);
        }
        setTimeout(() => { setLogs(current => current.filter(l => l.timestamp !== result.timestamp)); }, 5000);
    }, [character.campaign_id, character.id, character.name]);

    useEffect(() => {
        const interval = window.setInterval(() => {
            setLogs(prev => prev.filter(log => Number(log.timestamp) > 0 && Date.now() - Number(log.timestamp) < 5000));
        }, 1000);
        return () => window.clearInterval(interval);
    }, []);

    const handle3DRollComplete = useCallback((id: string, groupResults: any[]) => {
        if (activeRollItemRef.current && activeRollItemRef.current.id === id) {
            const currentItem = activeRollItemRef.current;
            let physicalRolls: number[][] = [];

            if (Array.isArray(groupResults) && groupResults.length > 0) {
                if (groupResults[0].rolls && Array.isArray(groupResults[0].rolls)) {
                    physicalRolls = groupResults.map(g => g.rolls.map((r: any) => Number(r.value || r)));
                } else if (groupResults[0].value !== undefined) {
                    const groupsMap: { [groupId: number]: number[] } = {};
                    groupResults.forEach((die: any) => {
                        const gIdx = typeof die.groupId === 'number' ? die.groupId : 0;
                        if (!groupsMap[gIdx]) groupsMap[gIdx] = [];
                        groupsMap[gIdx].push(Number(die.value));
                    });
                    physicalRolls = currentItem.parsed.groups.map((_, idx) => groupsMap[idx] || []);
                    if (physicalRolls.every(arr => arr.length === 0)) {
                        const allVals = groupResults.map(d => Number(d.value));
                        let currentOffset = 0;
                        physicalRolls = currentItem.parsed.groups.map(g => {
                            const slice = allVals.slice(currentOffset, currentOffset + g.count);
                            currentOffset += g.count;
                            return slice;
                        });
                    }
                }
            }

            const result = evaluateParsedFormula(currentItem.parsed, physicalRolls, currentItem.label, currentItem.timestamp);
            finalizeRoll(result);
            if (currentItem.onCompleteCallback) {
                currentItem.onCompleteCallback(result);
            }
            setCurrent3DRequest(null);
            setActiveRollItem(null);
        }
    }, [finalizeRoll]);

    const handle3DRollError = useCallback((id: string, error: Error) => {
        console.warn('3D dice roll fallback due to:', error);
        if (activeRollItemRef.current && activeRollItemRef.current.id === id) {
            const currentItem = activeRollItemRef.current;
            const fallbackResult = evaluateFallbackRoll(currentItem.parsed, currentItem.label, currentItem.timestamp);
            finalizeRoll(fallbackResult);
            if (currentItem.onCompleteCallback) {
                currentItem.onCompleteCallback(fallbackResult);
            }
            setCurrent3DRequest(null);
            setActiveRollItem(null);
        }
    }, [finalizeRoll]);

    useEffect(() => {
        if (!activeRollItem && rollQueue.length > 0) {
            const [nextItem, ...remaining] = rollQueue;
            setRollQueue(remaining);
            setActiveRollItem(nextItem);
            setCurrent3DRequest({
                id: nextItem.id,
                notation: nextItem.diceBoxNotation,
                color: nextItem.color,
                customization: nextItem.customization,
            });
        }
    }, [activeRollItem, rollQueue]);

    const roll = (
        formula: string,
        label: string,
        preResultOptions?: RollResult | ((result: RollResult) => void),
        onCompleteCallback?: (result: RollResult) => void
    ): RollResult => {
        let preResult: RollResult | undefined;
        let callback = onCompleteCallback;

        if (typeof preResultOptions === 'function') {
            callback = preResultOptions;
        } else if (preResultOptions) {
            preResult = preResultOptions;
        }

        if (preResult) {
            finalizeRoll(preResult);
            if (callback) callback(preResult);
            return preResult;
        }

        const parsed = parseRollFormula(formula);
        const is3DEnabled = character.show3DDice !== false;
        const prefersReducedMotion = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        if (!parsed || !is3DEnabled || prefersReducedMotion) {
            const fallbackResult = parsed ? evaluateFallbackRoll(parsed, label) : rollDice(formula, label);
            finalizeRoll(fallbackResult);
            if (callback) callback(fallbackResult);
            return fallbackResult;
        }

        const requestId = `roll-${Date.now()}-${Math.random().toString(36).substring(2,7)}`;
        const newItem = {
            id: requestId,
            formula,
            label,
            parsed,
            diceBoxNotation: parsed.groups.map(g => ({
                qty: g.count,
                sides: g.sides,
                modifier: 0,
            })),
            color: character.diceColor || character.themeColor || '#c9ad6a',
            customization: character.diceCustomization,
            timestamp: Date.now(),
            onCompleteCallback: callback,
        };

        setRollQueue(prev => [...prev, newItem]);

        return {
            formula,
            label,
            total: 0,
            rolls: [],
            timestamp: newItem.timestamp,
        };
    };

    const handlePickACard = (isFree = false, specificCardName?: string, cost = 1, extraMultiplier = 1, useGuided = false, giveAlly = false, forceOne = false, guidedData: {a:number;b:number;keep:number}[] = []) => {
        const cardTable = character.classes
            .map(c => (c.definition as any).options?.pickACardTable)
            .find((table: any) => Array.isArray(table) && table.length > 0) || [];
        const cmClass = character.classes.find(c => (c.definition as any).options?.pickACardTable);
        const lvl = cmClass ? cmClass.level : 1;
        const dieSize = 20;
        const drawCount = (specificCardName || forceOne) ? 1 : (lvl >= 20 ? 3 : lvl >= 14 ? 2 : 1) * extraMultiplier;
        const isWorldActive = character.activeCards?.some(c => c.name === 'The World');
        const effectiveIsFree = isFree || isWorldActive;
        const totalCost = effectiveIsFree ? 0 : (specificCardName ? (specificCardName === 'The World' ? 3 : cost) : 0);
        const choicePoints = character.featureUsage['Choice Points'];
        if (!effectiveIsFree && (!choicePoints || choicePoints.current < totalCost)) {
            alert(`Need ${totalCost} Choice Points!`);
            return;
        }
        if (specificCardName === 'The Devil' && (character.activeCards || []).some((card: any) => card.name === 'The Devil')) {
            alert('The Devil is already active.');
            return;
        }
        const drawn: any[] = [];
        for (let draw = 0; draw < drawCount; draw += 1) {
            let rollVal: number;
            let card: any;
            if (specificCardName && draw === 0) {
                card = cardTable.find((c: any) => c.name === specificCardName);
                rollVal = card?.roll || 21;
            } else {
                const preGuided = guidedData[draw];
                const first = preGuided?.a ?? rollDice(`1d${dieSize}`, 'Pick a Card').total;
                const guided = useGuided && lvl >= 14;
                const second = guided ? (preGuided?.b ?? rollDice(`1d20`, 'Guided Pull').total) : first;
                if (guided) {
                    const chosen = preGuided?.keep || Math.max(first, second);
                    roll('1d20', `Guided Pull: ${first} / ${second} (kept ${chosen})`, { formula: '1d20', label: 'Guided Pull', total: chosen, rolls: [first, second], timestamp: Date.now() } as any);
                    rollVal = chosen;
                } else rollVal = first;
                card = cardTable.find((c: any) => c.roll === rollVal);
            }
            if (card) drawn.push({ ...card, rollVal });
        }
        if (drawn.length === 0) return;
        drawn.forEach((card: any) => roll(`1d${dieSize}`, `Pick a Card: ${card.name} (${card.rollVal})`, { formula: `1d${dieSize}`, label: `Pick a Card: ${card.name}`, total: card.rollVal, rolls: [card.rollVal], timestamp: Date.now() } as any));
        setCharacter(prev => {
            const activeCards = prev.activeCards || [];
            const chaMod = calculateModifier(getStat('cha'));
            const newCards = drawn.filter((card: any) => card.duration !== 'Instantaneous').map((card: any) => ({ roll: card.rollVal, name: card.name, duration: card.duration, timestamp: Date.now() + Math.random(), roundsRemaining: card.duration === 'Long' ? Math.max(1, rollDice('2d4', 'Long duration').total + chaMod) : card.duration === 'Medium' ? Math.max(1, rollDice('1d4', 'Medium duration').total + chaMod) : undefined }));
            const updatedCards = giveAlly ? activeCards : [...activeCards, ...newCards];
            drawn.filter((card: any) => card.duration === 'Instantaneous').forEach((card: any) => { if (card.name === 'The Tower') roll('8d10', 'The Tower damage'); });
            const freeSpellMap: Record<string, string> = { 'The High Priestess': 'Free 1st-level spell', 'The Hierophant': 'Bless', 'The Lovers': 'Charm Person', 'The Hermit': 'Invisibility' };
            const newFreeSpells = drawn.map((card: any) => freeSpellMap[card.name]).filter(Boolean);
            const support = (character.classes || []).find((cls: any) => cls.definition?.index === 'card-master' && /support cards/i.test(String(cls.subclass?.name || '')));
            const durationLimit = support ? (Number(support.level) >= 20 ? 7 : Number(support.level) >= 16 ? 5 : 3) : 2;
            const countExhaustion = (cards: any[]) => {
                const counts: Record<string, number> = {};
                cards.forEach(card => { counts[card.duration] = (counts[card.duration] || 0) + 1; });
                return Object.values(counts).reduce((sum, count) => sum + Math.max(0, count - durationLimit), 0);
            };
            const diff = countExhaustion(updatedCards) - countExhaustion(activeCards);
            const featureUsage = { ...prev.featureUsage };
            if (!effectiveIsFree && featureUsage['Choice Points']) featureUsage['Choice Points'] = { ...featureUsage['Choice Points'], current: Math.max(0, Number(featureUsage['Choice Points'].current) - totalCost) };
            if (useGuided && featureUsage['Guided Pull']) featureUsage['Guided Pull'] = { ...featureUsage['Guided Pull'], current: Math.max(0, Number(featureUsage['Guided Pull'].current) - 1) };
            let currentHp = prev.currentHp;
            let tempHp = prev.tempHp || 0;
            drawn.forEach((card: any) => {
                if (card.name === 'The Empress') tempHp = Math.max(tempHp, 2 * lvl);
                if (card.name === 'The Sun') currentHp = Math.min(prev.maxHp, Number(currentHp || 0) + 8 * (1 + Math.floor(Math.random() * 10)) + calculateModifier(getStat('cha')));
            });
            return { ...prev, activeCards: updatedCards, currentHp, tempHp, cardFreeSpells: [...(prev.cardFreeSpells || []), ...newFreeSpells], exhaustion: Math.min(6, (prev.exhaustion || 0) + Math.max(0, diff)), featureUsage };
        });
    };

    const removeActiveCard = (timestamp: number) => {
        setCharacter(prev => ({
            ...prev,
            activeCards: (prev.activeCards || []).filter(c => c.timestamp !== timestamp)
        }));
    };

    const setExhaustion = (val: number) => {
        setCharacter(prev => ({ ...prev, exhaustion: Math.max(0, Math.min(6, val)) }));
    };

    const triggerRollMenu = (e: React.MouseEvent, formula: string, label: string) => {
        e.preventDefault(); e.stopPropagation();
        setRollMenu({ x: e.clientX, y: e.clientY, formula, label });
    };

    const handleContextMenuRoll = (mode: 'normal' | 'advantage' | 'disadvantage') => {
        if (rollMenu) {
            const { formula, label } = rollMenu;
            let finalFormula = formula;
            if (mode === 'advantage') finalFormula = formula.replace(/(\d*)d20/, '2d20kh1');
            else if (mode === 'disadvantage') finalFormula = formula.replace(/(\d*)d20/, '2d20kl1');
            roll(finalFormula, label + (mode === 'advantage' ? ' (Adv)' : mode === 'disadvantage' ? ' (Dis)' : ''));
            setRollMenu(null);
        }
    };

    useEffect(() => {
        const active = character.activeWildShape;
        if (!active?.creature?.actions?.length) return;
        const cleanedActions = active.creature.actions.map((action: any) => {
            const name = String(action.name || '')
                .replace(/\s*\((?:Primal[^)]*|Lunar[^)]*)\)/gi, '')
                .replace(/\s+/g, ' ')
                .trim();
            const desc = String(action.desc || '')
                .replace(/\s*Primal Strike: \+\d+d\d+[^.]*\./gi, '')
                .replace(/\s*Lunar Form: \+\d+d\d+[^.]*\./gi, '')
                .replace(/\s+/g, ' ')
                .trim();
            return { ...action, name, desc };
        });
        if (JSON.stringify(cleanedActions) === JSON.stringify(active.creature.actions)) return;
        setCharacter(prev => prev.activeWildShape ? ({ ...prev, activeWildShape: { ...prev.activeWildShape, creature: { ...prev.activeWildShape.creature, actions: cleanedActions } } }) : prev);
    }, [character.activeWildShape?.creature]);

    const handleDamageTrigger = (dmg: number) => {
        if (character.activeWildShape && character.activeWildShape.currentHp === 0) setCharacter(prev => ({ ...prev, activeWildShape: null }));
        if (character.activeConcentration) { const dc = Math.max(10, Math.floor(dmg / 2)); setConcentrationCheck({ dc, spellName: character.activeConcentration.name }); }
    };

    const handleCreatureAction = (creature: CreatureDetail) => {
        if (creatureModalMode === 'wildshape') {
            const newFeatures = { ...character.featureUsage };
            if (newFeatures['Wild Shape'] && newFeatures['Wild Shape'].current > 0) {
                newFeatures['Wild Shape'] = { ...newFeatures['Wild Shape'], current: newFeatures['Wild Shape'].current - 1 };
            }
            const rules = getWildShapeRules(character);
            const augmentedCreature: CreatureDetail = {
                ...creature,
                ac: rules.ac ?? creature.ac,
                hp: rules.tempHp,
                hit_dice: `${rules.tempHp} Temporary HP`,
                actions: (creature.actions || []).map((action: any) => ({
                    ...action,
                    desc: action.desc,
                    name: action.name,
                })),
            };
            setCharacter(prev => ({
                ...prev,
                featureUsage: newFeatures,
                activeWildShape: {
                    creature: augmentedCreature,
                    currentHp: rules.tempHp,
                    maxHp: rules.tempHp,
                    ac: rules.ac ?? creature.ac,
                    tempHp: true,
                }
            }));
        } else if (creatureModalMode === 'familiar') {
            setCharacter(prev => ({
                ...prev,
                activeFamiliar: { creature, currentHp: creature.hp, maxHp: creature.hp }
            }));
        } else if (creatureModalMode === 'polymorph') {
            setCharacter(prev => ({
                ...prev,
                activePolymorph: { creature, currentHp: creature.hp, maxHp: creature.hp }
            }));
        }
        setShowCreatureModal(false);
    };

    const handleWildShapeRevert = () => {
        setCharacter(prev => ({ ...prev, activeWildShape: null }));
    };

    const handleCreatureHpChange = (type: 'wildshape' | 'familiar' | 'polymorph', amount: number) => {
        setCharacter(prev => {
            const key = type === 'wildshape' ? 'activeWildShape' : type === 'familiar' ? 'activeFamiliar' : 'activePolymorph';
            const active = prev[key];
            if (!active) return prev;

            const newHp = Math.max(0, Math.min(active.maxHp, active.currentHp + amount));
            if (newHp === 0) {
                // All active creature forms (wild shape, familiar, polymorph) drop on 0 HP
                return { ...prev, [key]: null };
            }
            return { ...prev, [key]: { ...active, currentHp: newHp } };
        });
    };

    const handleSummonCannon = (cannon: EldritchCannonDetail, slotLevel: number) => {
        setCharacter(prev => {
            const newSlots = { ...prev.spellSlots };
            if (slotLevel > 0) {
                newSlots[slotLevel] = { ...newSlots[slotLevel], current: Math.max(0, newSlots[slotLevel].current - 1) };
            }
            const newFeatures = { ...prev.featureUsage };
            const cannonKey = Object.keys(newFeatures).find(key => /eldritch cannon/i.test(key));
            if (slotLevel === 0 && cannonKey && Number(newFeatures[cannonKey].current) > 0) {
                newFeatures[cannonKey] = { ...newFeatures[cannonKey], current: Math.max(0, Number(newFeatures[cannonKey].current) - 1) };
            }
            const addWidget = (entries: string[]) => entries[0] === 'eldritchCannon' ? entries : ['eldritchCannon', ...entries.filter(id => id !== 'eldritchCannon')];
            return {
                ...prev,
                activeEldritchCannon: cannon,
                eldritchCannonFreebieUsed: true,
                featureUsage: newFeatures,
                spellSlots: newSlots,
                layout: {
                    ...prev.layout,
                    left: (prev.layout.left || []).filter(id => id !== 'eldritchCannon'),
                    right: addWidget(prev.layout.right || []),
                    mobile: addWidget(prev.layout.mobile || []),
                },
            };
        });
    };

    const dismissEldritchCannon = () => {
        setCharacter(prev => ({ ...prev, activeEldritchCannon: null }));
    };

    useEffect(() => {
        if (!character.activeEldritchCannon) return;
        if (character.layout.right?.[0] === 'eldritchCannon' && character.layout.mobile?.[0] === 'eldritchCannon' && !character.layout.left?.includes('eldritchCannon')) return;
        setCharacter(prev => {
            if (!prev.activeEldritchCannon) return prev;
            const left = (prev.layout.left || []).filter(id => id !== 'eldritchCannon');
            const right = ['eldritchCannon', ...(prev.layout.right || []).filter(id => id !== 'eldritchCannon')];
            const mobile = ['eldritchCannon', ...(prev.layout.mobile || []).filter(id => id !== 'eldritchCannon')];
            return { ...prev, layout: { ...prev.layout, left, right, mobile } };
        });
    }, [character.activeEldritchCannon]);

    useEffect(() => {
        const nextLayout = reconcileArtificerLayout(character);
        const current = character.layout || { left: [], right: [], mobile: [] };
        if (JSON.stringify(nextLayout) === JSON.stringify(current)) return;
        setCharacter(prev => ({ ...prev, layout: nextLayout }));
    }, [character.classes, character.classFeatures?.map((feature: any) => feature.name).join('|'), character.level, character.armorModel, character.replicatedItems, character.spellStoringItem?.spell, character.choices.length]);

    const handleSummonDefender = (defender: SteelDefenderDetail) => {
        setCharacter(prev => ({ ...prev, activeSteelDefender: defender }));
    };

    const handleRest = (type: 'short' | 'long') => {
        if (type === 'short') { setShowShortRestModal(true); return; }
        setShowLongRestConfirm(true);
    };

    const performRest = (type: 'short' | 'long') => {
        setCharacter(prev => {
            const newSlots = {...prev.spellSlots};
            Object.keys(newSlots).forEach(lvl => { newSlots[parseInt(lvl)].current = newSlots[parseInt(lvl)].max; });
            const newFeatures = {...prev.featureUsage};
            const clearedConditions = { ...(prev.activeConditions || {}) };
            delete clearedConditions['dragon-wings'];
            delete clearedConditions['innate-sorcery'];
            ['down-but-not-out','haymaker','dread-hand','arena-persona','scrap-like-a-sleuth','dig-deep'].forEach(key => delete clearedConditions[key]);
            const resourceDefinitions = new Map(getResourceDefinitions(prev).map(resource => [resource.name, resource]));
            Object.keys(newFeatures).forEach(key => {
                const resetRule = (newFeatures[key] as any).reset || 'long';
                const resource = resourceDefinitions.get(key);
                if (type === 'long' || resetRule === 'short') {
                    if (resource?.regain && type === 'long') {
                        const regained = rollDice(resource.regain, key).total;
                        newFeatures[key].current = Math.min(newFeatures[key].max, Number(newFeatures[key].current || 0) + regained);
                    } else {
                        newFeatures[key].current = newFeatures[key].max;
                    }
                }
            });
            const newHitDiceUsage = { ...prev.hitDiceUsage };
            const totalDicePerSize: Record<string, number> = {};
            prev.classes.forEach(c => { const size = String(c.definition.hit_die); totalDicePerSize[size] = (totalDicePerSize[size] || 0) + c.level; });
            let recoveryPool = Math.max(1, Math.floor(prev.level / 2));
            const sortedSizes = Object.keys(totalDicePerSize).sort((a, b) => parseInt(b) - parseInt(a));
            for (const size of sortedSizes) {
                const spent = newHitDiceUsage[size] || 0;
                const recovery = Math.min(spent, recoveryPool);
                newHitDiceUsage[size] = spent - recovery;
                recoveryPool -= recovery;
                if (recoveryPool <= 0) break;
            }
            const hasResourceful = [...(prev.race?.traits || []), ...(prev.subrace?.traits || [])]
                .some((trait: any) => /resourceful/i.test(String(trait.name || '')) || /Heroic Inspiration whenever/i.test(String((trait.desc || []).join(' '))));
            return {
                ...prev,
                currentHp: prev.maxHp,
                tempHp: 0,
                activeConditions: clearedConditions,
                activeConcentration: null,
                spellSlots: newSlots,
                featureUsage: newFeatures,
                freeCastUsage: {},
                hitDiceUsage: newHitDiceUsage,
                inventory: (prev.inventory || []).map((item: any) => {
                    if (!item.maxCharges) return item;
                    const regain = /wand of magic missiles/i.test(item.name) ? 1 + Math.floor(Math.random() * 6) + 1 : Number(item.maxCharges);
                    return { ...item, charges: Math.min(Number(item.maxCharges), Number(item.charges || 0) + regain) };
                }),
                activeSteelDefender: prev.activeSteelDefender ? { ...prev.activeSteelDefender, hp: prev.activeSteelDefender.maxHp } : prev.activeSteelDefender,
                pugilistHound: prev.pugilistHound ? { ...prev.pugilistHound, hp: prev.pugilistHound.maxHp, tempHp: 0 } : prev.pugilistHound,
                experimentalElixirs: [],
                activeCards: [],
                foolStacks: 0,
                cardFreeSpells: [],
                emergencyReserve: (prev.emergencyReserve || []).map((entry: any) => ({ ...entry, used: false })),
                activeRite: null,
                hybridForm: false,
                brandTarget: '',
                activeMutagens: [],
                aetherWalkActive: false,
                experimentalElixir: undefined,
                classFeatures: (prev.classFeatures || []).filter((feature: any) => !/^Experimental Elixir:/i.test(feature.name || '') && !(/^Persona Adopted$/i.test(String(feature.name || '')) || /^(.+)\s+\(Active\)$/i.test(String(feature.name || '')))),
                exhaustion: Math.max(0, Number(prev.exhaustion || 0) - 1),
                eldritchCannonFreebieUsed: false,
                inspiration: hasResourceful ? true : prev.inspiration
            };
        });
    };

    const performLevelUp = async (classIndex: string, updates: Partial<CharacterState>) => {
        const newClasses = updates.classes || character.classes;
        const newSlots = mergeSpellSlotCurrents(getSpellSlots(newClasses), character.spellSlots);
        const projected: CharacterState = { ...character, ...updates, classes: newClasses };
        const newFeatures = { ...character.featureUsage };

        getResourceDefinitions(projected).forEach(resource => {
            const existing = newFeatures[resource.name];
            const spent = existing ? Math.max(0, existing.max - existing.current) : 0;
            newFeatures[resource.name] = {
                max: resource.max,
                current: Math.max(0, resource.max - spent),
                reset: resource.reset
            };
        });

        setCharacter(prev => ({ ...prev, ...updates, spellSlots: newSlots, featureUsage: newFeatures }));
    };

    const handleExport = () => {
        const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(character, null, 2));
        const anchor = document.createElement('a');
        anchor.setAttribute("href", dataStr);
        anchor.setAttribute("download", `${character.name.replace(/\s+/g, '_')}_sheet.json`);
        anchor.click();
        anchor.remove();
    };

    const updateQuantity = (id: string, newQty: number) => {
        if (newQty <= 0) { setCharacter(prev => ({ ...prev, inventory: prev.inventory.filter(i => i.id !== id) })); if (selectedDetail?.id === id) setSelectedDetail(null); return; }
        setCharacter(prev => ({ ...prev, inventory: prev.inventory.map(i => i.id === id ? { ...i, quantity: newQty } : i) }));
    };

    const handleDuplicateToHomebrew = (type: 'item' | 'spell', data: any) => {
        setHomebrewInitialTab(type);
        setHomebrewInitialData(data);
        setShowHomebrewModal(true);
    };

    const addItemNow = (item: EquipmentDetail) => {
        const newItem: InventoryItem = {
            ...item,
            id: `${item.index}-${Date.now()}`,
            quantity: 1,
            equipped: false,
            attuned: false
        };
        setCharacter(prev => ({
            ...prev,
            inventory: [...prev.inventory, newItem]
        }));
        setShowItemSearchModal(false);
        setCustomizingItem(null);
    };

    const handleAddItem = async (item: EquipmentDetail) => {
        if ((item as any).template || (item as any).choice) {
            setCustomizingItem(item);
            return;
        }
        addItemNow(item);
    };

    const toggleAttunement = (id: string) => {
        setCharacter(prev => {
            const item = prev.inventory.find(i => i.id === id);
            if (!item) return prev;
            if (item.attuned && (item as any).cursed) { alert(`${item.name} is cursed; you cannot end attunement.`); return prev; }
            if (!item.attuned && prev.inventory.filter(i => i.attuned).length >= maxAttunements) { alert(`Maximum attunement slots (${maxAttunements}) reached.`); return prev; }
            const allowedClasses = (item as any).attunement_classes || [];
            if (!item.attuned && allowedClasses.length > 0) {
                const classNames = character.classes.map(entry => entry.definition.name.toLowerCase());
                const isSpellcaster = character.classes.some(entry => { const profile = getCasterProfileFor(entry); return profile && profile.type !== 'none'; });
                const qualifies = allowedClasses.some((allowed: string) => {
                    const key = String(allowed).toLowerCase();
                    if (key === 'spellcaster' || key === 'spellcaster (any)' || key === 'any spellcaster') return isSpellcaster;
                    return classNames.includes(key);
                });
                if (!qualifies) {
                    alert(`${item.name} can only be attuned by: ${allowedClasses.join(', ')}.`);
                    return prev;
                }
            }
            return { ...prev, inventory: prev.inventory.map(i => i.id === id ? { ...i, attuned: !i.attuned } : i) };
        });
    };
    const toggleEquipped = (id: string) => {
        setCharacter(prev => {
            const target = prev.inventory.find(i => i.id === id);
            if (!target) return prev;
            if (target.equipped && (target as any).cursed) {
                alert(`${target.name} is cursed; you cannot remove it.`);
                return prev;
            }
            const isBodyArmor = (entry: any) => Boolean(entry.armor_category)
                && !/shield/i.test(String(entry.armor_category))
                && /light|medium|heavy/i.test(String(entry.armor_category));
            return {
                ...prev,
                inventory: prev.inventory.map(i => {
                    if (i.id === id) return { ...i, equipped: !i.equipped };
                    if (!target.equipped && isBodyArmor(target) && isBodyArmor(i)) return { ...i, equipped: false };
                    return i;
                }),
            };
        });
    };
    const toggleItemFlag = (id: string, flag: keyof InventoryItem) => {
        setCharacter(prev => ({
            ...prev,
            inventory: prev.inventory.map(i => i.id === id ? { ...i, [flag]: !i[flag] } : i)
        }));
    };
    const toggleFavorite = (id: string) => {
        setCharacter(prev => {
            const newFavs = prev.favorites?.includes(id) ? (prev.favorites || []).filter(fav => fav !== id) : [...(prev.favorites || []), id];
            return { ...prev, favorites: newFavs };
        });
    };

    const findResourceDetailsTarget = (resourceName: string, usage: any) => {
        const normalized = (value: any) => String(value || '').toLowerCase().replace(/\s+/g, ' ').trim();
        const item = character.inventory.find(entry =>
            entry.id === usage?.itemId
            || resourceName.startsWith(`${entry.name}: `)
            || normalized(resourceName).startsWith(normalized(entry.name) + ':')
            || normalized(entry.name) === normalized(usage?.source)
        );
        if (item) return item;
        const features = [
            ...(character.classFeatures || []),
            ...character.classes.flatMap(cls => [
                ...(cls.definition.feature_details || []),
                ...((cls.subclass as any)?.feature_details || []),
            ]),
            ...(character.feats || []),
            ...((character.race as any)?.traits || []),
            ...((character.subrace as any)?.traits || []),
        ];
        const source = normalized(usage?.source);
        if (source) {
            const bySource = features.find(entry => normalized(entry.name) === source);
            if (bySource) return { ...bySource, id: bySource.index || bySource.name };
        }
        const key = normalized(resourceName).replace(/\s*\([^)]*\)\s*/g, ' ').trim();
        const feature = features.find(entry => {
            const name = normalized(entry.name);
            const effects = Array.isArray(entry.effects) ? entry.effects : [];
            return name === key
                || key === name.replace(/\s*\([^)]*\)\s*/g, ' ').trim()
                || key.startsWith(name + ':')
                || name.startsWith(key + ':')
                || effects.some((effect: any) => normalized(effect.name) === key);
        });
        return feature ? { ...feature, id: feature.index || feature.name } : null;
    };

    const openResourceDetails = (resourceName: string, usage: any) => {
        const target = findResourceDetailsTarget(resourceName, usage);
        if (target) setSelectedDetail(target);
    };

    const renderWidget = (type: string, key?: string) => {
        const widgetKey = key || type;
        switch (type) {
            case 'spellStoringItem': {
                const activeStoredSpell = character.spellStoringItem?.spell || '';
                const key = Object.keys(character.featureUsage || {}).find(name => /^Spell-Storing Item/i.test(name));
                const usage = key ? character.featureUsage[key] : null;
                return (
                    <div key={widgetKey} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3`}>
                        <div className="flex justify-between items-center mb-2">
                            <h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest">Spell-Storing Item</h3>
                            <span className="text-[9px] text-gray-500 font-bold uppercase">Artificer</span>
                        </div>
                        <div className="text-sm font-bold text-white">{activeStoredSpell || 'No stored spell'}</div>
                        <div className="text-[10px] text-gray-500 mb-2">Uses: {activeStoredSpell && usage ? `${usage.current} / ${usage.max}` : '—'}</div>
                        <select value="" onChange={e => {
                            const newSpell = e.target.value;
                            if (!newSpell) return;
                                                        const max = Math.max(1, 2 * intMod);
                            setCharacter(prev => {
                                const choices = (prev.choices || []).some((choice: any) => choice.revertData?.isSpellStoringItem)
                                    ? (prev.choices || []).map((choice: any) => choice.revertData?.isSpellStoringItem ? { ...choice, value: newSpell } : choice)
                                    : [...(prev.choices || []), { id: 'spell-storing-item', level: 11, source: 'Artificer', type: 'spell', label: 'Spell-Storing Item', value: newSpell, count: 1, revertData: { isSpellStoringItem: true } } as any];
                                const featureUsage = { ...(prev.featureUsage || {}) };
                                Object.keys(featureUsage).forEach(key => { if (/^Spell-Storing Item/i.test(key)) delete featureUsage[key]; });
                                featureUsage[`Spell-Storing Item (${newSpell})`] = { max, current: max, reset: 'long', source: 'Artificer' };
                                return { ...prev, spellStoringItem: { spell: newSpell }, choices, featureUsage };
                            });
                        }} className="w-full bg-black/40 border border-gray-700 rounded px-2 py-1 text-[9px] text-gray-300 mb-2">
                            <option value="">Change stored spell…</option>
                            {storingSpellOptions.map((spell: any) => <option key={spell.index} value={spell.name}>{spell.name}</option>)}
                        </select>
                        <button disabled={!usage || usage.current <= 0} onClick={() => { if (!usage || !key) return; setCharacter(prev => ({ ...prev, featureUsage: { ...prev.featureUsage, [key]: { ...prev.featureUsage[key], current: Math.max(0, Number(prev.featureUsage[key].current) - 1) } } })); }} className="w-full py-2 bg-dnd-gold/15 border border-dnd-gold/40 text-dnd-gold text-[10px] font-black uppercase rounded hover:bg-dnd-gold hover:text-black disabled:opacity-40">Spend Use</button>
                    </div>
                );
            }
            case 'experimentalElixir': {
                const isAlchemist = /alchemist/i.test(String(character.classes?.[0]?.subclass?.name || ''));
                if (!isAlchemist) return null;
                const table = ['Healing', 'Swiftness', 'Resilience', 'Boldness', 'Flight', 'Transformation'];
                const elixirs = (character.experimentalElixirs && character.experimentalElixirs.length > 0)
                    ? character.experimentalElixirs
                    : (character.experimentalElixir ? [character.experimentalElixir] : []);
                const elixirUsageKey = Object.keys(character.featureUsage || {}).find(key => /experimental elixir/i.test(key));
                const elixirFree = elixirUsageKey ? character.featureUsage[elixirUsageKey] : null;
                const activeElixirFeature = (character.classFeatures || []).find((feature: any) => /^Experimental Elixir:/i.test(feature.name || ''));
                const effectFor = (result: string) => result === 'Healing' ? 'Restore 2d4 + INT HP.' : result === 'Swiftness' ? '+10 ft. walking speed for 1 hour.' : result === 'Resilience' ? '+1 AC for 1 hour.' : result === 'Boldness' ? 'Add 1d4 to attack rolls and saving throws for 1 hour.' : result === 'Flight' ? 'Fly speed 10 ft. for 1 hour.' : result === 'Transformation' ? 'Alter your appearance for 1 hour.' : '';
                const removeElixir = (prev: any, result: string, heal: number) => {
                    const remaining = [...elixirs];
                    const index = remaining.indexOf(result);
                    if (index >= 0) remaining.splice(index, 1);
                    const featureName = `Experimental Elixir: ${result}`;
                    const effects = result === 'Swiftness' ? [{ type: 'bonus', target: 'speed', value: 10 }]
                        : result === 'Resilience' ? [{ type: 'bonus', target: 'ac', value: 1, condition: 'not:heavy_armor', conditions: ['not:heavy_armor'] }]
                        : result === 'Boldness' ? [{ type: 'bonus', target: 'saves', value: '1d4' }]
                        : result === 'Flight' ? [{ type: 'bonus', target: 'fly_speed', value: 10 }]
                        : [];
                    return {
                        ...prev,
                        experimentalElixirs: remaining,
                        currentHp: heal > 0 ? Math.min(Number(prev.maxHp || 0), Number(prev.currentHp || 0) + Math.max(0, heal)) : prev.currentHp,
                        classFeatures: result === 'Healing'
                            ? (prev.classFeatures || []).filter((feature: any) => !/^Experimental Elixir:/i.test(feature.name || ''))
                            : [...(prev.classFeatures || []).filter((feature: any) => !/^Experimental Elixir:/i.test(feature.name || '')), {
                                index: `experimental-elixir-${result.toLowerCase()}`, name: featureName, level: 3, source: 'Alchemist', type: 'Class',
                                desc: [`${result} elixir; lasts 1 hour.`], effects,
                            } as any],
                    };
                };
                const applyElixir = (result: string) => {
                    if (result === 'Healing') {
                        roll(`2d4+${intMod}`, 'Experimental Elixir: Healing', (rollResult) => setCharacter(prev => removeElixir(prev, result, rollResult.total)));
                        return;
                    }
                    setCharacter(prev => removeElixir(prev, result, 0));
                };
                return (
                    <div key={widgetKey} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3`}>
                        <div className="flex justify-between items-center mb-2">
                            <h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest">Experimental Elixir</h3>
                            <span className="text-[9px] text-gray-500 font-bold uppercase">Alchemist</span>
                        </div>
                        <div className="flex gap-1 mb-2">
                            <button disabled={!elixirFree || Number(elixirFree.current) <= 0} onClick={() => setCharacter(prev => {
                                const featureUsage = { ...(prev.featureUsage || {}) };
                                if (elixirUsageKey && featureUsage[elixirUsageKey]) featureUsage[elixirUsageKey] = { ...featureUsage[elixirUsageKey], current: Math.max(0, Number(featureUsage[elixirUsageKey].current) - 1) };
                                return { ...prev, featureUsage, experimentalElixirs: [...elixirs, table[Math.floor(Math.random() * table.length)]] };
                            })} className="flex-1 py-1.5 bg-dnd-gold/15 border border-dnd-gold/40 text-dnd-gold text-[9px] font-black uppercase rounded hover:bg-dnd-gold hover:text-black transition-colors disabled:opacity-40">Roll d6 ({elixirFree ? `${elixirFree.current}/${elixirFree.max}` : 0})</button>
                            <select value={elixirChoice} onChange={e => setElixirChoice(e.target.value)} className="bg-black/40 border border-gray-700 rounded px-1 text-[8px] text-gray-300">
                                {table.map(effect => <option key={effect} value={effect}>{effect}</option>)}
                            </select>
                            <button disabled={!Object.values(character.spellSlots || {}).some((slot: any) => Number(slot.current) > 0)} onClick={() => setCharacter(prev => {
                                const level = Object.keys(prev.spellSlots || {}).find(key => Number(prev.spellSlots[key]?.current) > 0);
                                if (!level) return prev;
                                return { ...prev, spellSlots: { ...prev.spellSlots, [level]: { ...prev.spellSlots[level], current: Math.max(0, prev.spellSlots[level].current - 1) } }, experimentalElixirs: [...elixirs, elixirChoice] };
                            })} className="px-2 py-1.5 bg-gray-800 border border-gray-700 text-gray-400 text-[8px] font-black uppercase rounded disabled:opacity-30">Make (slot)</button>
                        </div>
                        {activeElixirFeature && (
                            <div className="flex items-center justify-between bg-blue-900/20 border border-blue-900/50 rounded px-2 py-1 mb-2">
                                <span className="text-[9px] text-blue-300 font-bold">Active: {String(activeElixirFeature.name).replace(/^Experimental Elixir:\s*/i, '')}</span>
                                <button onClick={() => setCharacter(prev => ({ ...prev, classFeatures: (prev.classFeatures || []).filter((feature: any) => !/^Experimental Elixir:/i.test(feature.name || '')) }))} className="text-[8px] text-blue-400 uppercase font-bold">End</button>
                            </div>
                        )}
                        <div className="space-y-1">
                            {elixirs.length === 0 && <div className="text-[9px] text-gray-600 italic">No elixirs made.</div>}
                            {elixirs.map((result, index) => (
                                <div key={`${result}-${index}`} className="bg-black/20 border border-gray-800 rounded p-1.5 flex items-center gap-2">
                                    <div className="flex-1 min-w-0">
                                        <div className="text-[9px] font-bold text-white">{result}</div>
                                        <div className="text-[8px] text-gray-500">{effectFor(result)}</div>
                                    </div>
                                    <button onClick={() => applyElixir(result)} className="px-2 py-1 bg-dnd-gold/15 border border-dnd-gold/40 text-dnd-gold rounded text-[8px] font-black uppercase">Drink</button>
                                </div>
                            ))}
                        </div>
                    </div>
                );
            }
            case 'magicItemTinker': {
                if (artificerLevel < 2) return null;
                const canTinker = artificerLevel >= 6;
                const drainKey = Object.keys(character.featureUsage || {}).find(key => /drain magic item/i.test(key));
                const drain = drainKey ? character.featureUsage[drainKey] : null;
                const transmuteKey = Object.keys(character.featureUsage || {}).find(key => /transmute magic item/i.test(key));
                const transmute = transmuteKey ? character.featureUsage[transmuteKey] : null;
                const made = character.replicatedItems || [];
                const plans = character.replicatePlans || [];
                const artificerClass = (character.classes || []).find((cls: any) => cls.definition?.index === 'artificer');
                const levelRow = ((artificerClass?.definition as any)?.level_table || []).find((row: any) => row.level === artificerLevel);
                const maxMade = Number(levelRow?.class_specific?.magic_items || Math.max(made.length, 1));
                const needsBasePlan = (plan: string) => /^(weapon|armor|shield) \+[123]$/i.test(plan) || /common magic item|uncommon wondrous|rare wondrous/i.test(plan);
                const buildItem = (name: string, baseName = '') => {
                    const baseDetail: any = baseName ? allEquipment.find((entry: any) => entry.name === baseName || entry.index === baseName) : null;
                    const armoryName = baseDetail?.name ? `${baseDetail.name}, +${name.match(/\+([123])/)?.[1] || 1}` : name.replace(/^(Weapon|Shield|Armor)\s+\+([123])$/i, '$1, +$2');
                    const plus = Number(name.match(/\+([123])/)?.[1] || 0);
                    const isWeapon = /weapon \+[123]/i.test(name);
                    const isShield = /shield \+[123]/i.test(name);
                    const isArmor = /armor \+[123]/i.test(name);
                    const isOpen = /common magic item|uncommon wondrous|rare wondrous/i.test(name);
                    if (isOpen && baseDetail) {
                        return { ...baseDetail, id: `replicated-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, index: `replicated-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, url: undefined, cost: undefined, sourcePlan: name, quantity: 1, equipped: false, attuned: false, is_magic: true, name: baseDetail.name, rarity: baseDetail.rarity || (/common/i.test(name) ? 'Common' : /rare/i.test(name) ? 'Rare' : 'Uncommon'), desc: baseDetail.desc || ['Replicated magic item.'], description: baseDetail.description || (baseDetail.desc || []).join('\n') } as any;
                    }
                    return {
                        id: `replicated-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
                        name: armoryName, sourcePlan: name, quantity: 1, weight: isWeapon ? (Number(baseDetail?.weight || 0) > 0 ? Number(baseDetail.weight) : 5) : isShield ? 6 : isArmor ? (/studded leather/i.test(baseDetail?.name || armoryName) ? 13 : Math.max(12, Number(baseDetail?.weight || 0))) : Number(baseDetail?.weight || 0), equipped: false, attuned: false,
                        is_magic: true,
                        requires_attunement: /wand of the war mage|boots of the winding path|eyes of charming|mind sharpener|dazzling weapon/i.test(name),
                        rarity: 'Uncommon',
                        equipment_category: baseDetail?.equipment_category || (isWeapon ? { index: 'weapon', name: 'Weapon' } : undefined),
                        weapon_category: baseDetail?.weapon_category || (isWeapon ? 'martial' : undefined),
                        weapon_range: isWeapon ? 'Melee' : undefined,
                        range: undefined,
                        damage: baseDetail?.damage || (isWeapon ? { damage_dice: '1d8', damage_type: { name: 'Bludgeoning' } } : undefined),
                        properties: baseDetail?.properties || (isWeapon ? ['Versatile'] : undefined),
                        versatileDamage: baseDetail?.versatileDamage,
                        armor_category: isShield ? 'shield' : (baseDetail?.armor_category || (isArmor ? (/studded leather/i.test(baseDetail?.name || armoryName) ? 'light' : 'medium') : undefined)),
                        armor_class: isShield ? { base: 2, dex_bonus: false } : (baseDetail?.armor_class || (isArmor ? (/studded leather/i.test(baseDetail?.name || armoryName) ? { base: 12, dex_bonus: true, max_bonus: null } : { base: 14, dex_bonus: true, max_bonus: 2 }) : undefined)),
                        desc: [isWeapon ? `+${plus} bonus to attack and damage rolls.` : isShield || isArmor ? `+${plus} bonus to Armor Class.` : 'Replicated magic item.'],
                        description: isWeapon ? `+${plus} bonus to attack and damage rolls.` : isShield || isArmor ? `+${plus} bonus to Armor Class.` : 'Replicated magic item.',
                        maxCharges: /wand of magic missiles/i.test(name) ? 7 : /wand of magic detection|wand of secrets/i.test(name) ? 3 : undefined,
                        charges: /wand of magic missiles/i.test(name) ? 7 : /wand of magic detection|wand of secrets/i.test(name) ? 3 : undefined,
                        modifiers: isWeapon ? [{ type: 'bonus', target: 'attack', value: plus }, { type: 'bonus', target: 'damage', value: plus }]
                            : /wand of the war mage \+[123]/i.test(name) ? [{ type: 'bonus', target: 'spell_attack', value: plus }]
                            : /cloak of elvenkind|boots of elvenkind/i.test(name) ? [{ type: 'advantage', target: 'stealth', value: 1, name }]
                            : isShield || isArmor ? [{ type: 'bonus', target: 'ac', value: plus }] : [],
                    } as any;
                };
                const setMade = (next: string[], oldName: string | null, newName: string | null, spendTransmute = false, baseName = '') => setCharacter(prev => {
                    const items = (prev.inventory || []).filter((item: any) => !oldName || String((item as any).sourcePlan || item.name).toLowerCase() !== oldName.toLowerCase());
                    if (newName) items.push(buildItem(newName, baseName));
                    return {
                        ...prev,
                        replicatedItems: next,
                        inventory: items,
                        choices: (prev.choices || []).map((choice: any) => choice.revertData?.isReplicatedItems ? { ...choice, value: next, revertData: { ...choice.revertData, pendingConfirm: false } } : choice),
                        featureUsage: spendTransmute && transmuteKey ? { ...prev.featureUsage, [transmuteKey]: { ...prev.featureUsage[transmuteKey], current: Math.max(0, Number(prev.featureUsage[transmuteKey].current) - 1) } } : prev.featureUsage,
                    };
                });
                return (
                    <div key={widgetKey} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3 space-y-3`}>
                        <div className="flex justify-between items-center">
                            <h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest">Magic Item Tinker</h3>
                            <span className="text-[9px] text-gray-500 font-bold uppercase">Made {made.length} / {maxMade}</span>
                        </div>
                        {canTinker && <div className="flex items-center gap-2">
                            <span className="text-[9px] text-gray-500 uppercase font-bold">Charge slot</span>
                            {Object.entries(character.spellSlots || {}).filter(([, slot]: any) => Number(slot.max) > 0).map(([level]) => Number(level)).map(level => (
                                <button key={level} onClick={() => setTinkerSlot(level)} className={`w-6 h-6 rounded text-[9px] font-black ${tinkerSlot === level ? 'bg-dnd-gold text-black' : 'bg-gray-800 text-gray-400'}`}>{level}</button>
                            ))}
                        </div>}
                        <div className="space-y-2">
                            {made.map((name: string) => {
                                const item: any = (character.inventory || []).find((entry: any) => String(entry.sourcePlan || entry.name).toLowerCase() === name.toLowerCase());
                                const rarity = String(item?.rarity || 'Uncommon');
                                const common = /^common\b/i.test(rarity);
                                const charges = Number(item?.charges || 0);
                                const maxCharges = Number(item?.maxCharges || 0);
                                const canCharge = Boolean(maxCharges > 0 && charges < maxCharges && character.spellSlots?.[tinkerSlot]?.current > 0);
                                return (
                                    <div key={name} className="bg-black/20 border border-gray-800 rounded-lg p-2 space-y-1.5">
                                        <div className="min-w-0">
                                            <div className="text-[10px] font-bold text-white break-words leading-tight">{item?.name || name}{item?.requires_attunement ? ' (A)' : ''}</div>
                                            <div className="text-[8px] text-gray-500">{maxCharges > 0 ? `${charges} / ${maxCharges} charges` : 'No charges'}</div>
                                        </div>
                                        <div className="grid grid-cols-2 gap-1">
                                            <select value="" onChange={e => { const target = e.target.value; if (!target) return; if (needsBasePlan(target)) { setPendingReplicate({ plan: target, oldName: name }); setPendingBase(''); } else { const next = made.map(entry => entry === name ? target : entry); setMade(next, name, target, false); } }} className="w-full bg-black/40 border border-gray-700 rounded px-1 py-1 text-[8px] text-gray-300">
                                                <option value="">Replace…</option>
                                                {plans.filter((plan: string) => plan !== name && !made.includes(plan)).map((plan: string) => <option key={plan} value={plan}>{plan}</option>)}
                                            </select>
                                            {canTinker && <select value="" disabled={!transmute || Number(transmute.current) <= 0} onChange={e => { const target = e.target.value; if (!target) return; const next = made.map(entry => entry === name ? target : entry); setMade(next, name, target, true); }} className="w-full bg-black/40 border border-gray-700 rounded px-1 py-1 text-[8px] text-dnd-gold disabled:opacity-30">
                                                <option value="">Transmute…</option>
                                                {plans.filter((plan: string) => plan !== name && !made.includes(plan)).map((plan: string) => <option key={plan} value={plan}>{plan}</option>)}
                                            </select>}
                                        </div>
                                        {canTinker && maxCharges > 0 && (
                                            <button disabled={charges <= 0} onClick={() => { setCharacter(prev => ({ ...prev, inventory: (prev.inventory || []).map((entry: any) => (entry.sourcePlan || entry.name) === name ? { ...entry, charges: Math.max(0, Number(entry.charges || 0) - 1) } : entry) })); if (/wand of magic missiles/i.test(item?.name || name)) roll('3d4+3', 'Wand of Magic Missiles'); else setSelectedDetail({ name: item?.name || name, desc: ['Spent one charge.'] } as any); }} className="w-full py-1 bg-dnd-gold/15 border border-dnd-gold/40 text-dnd-gold rounded text-[8px] font-black uppercase disabled:opacity-30">Use Charge</button>
                                        )}
                                        {canTinker && <div className="grid grid-cols-3 gap-1">
                                            <button disabled={!canCharge} onClick={() => setCharacter(prev => ({ ...prev, spellSlots: { ...prev.spellSlots, [tinkerSlot]: { ...prev.spellSlots[tinkerSlot], current: Math.max(0, prev.spellSlots[tinkerSlot].current - 1) } }, inventory: (prev.inventory || []).map((entry: any) => (entry.sourcePlan || entry.name) === name ? { ...entry, charges: Math.min(maxCharges, charges + tinkerSlot) } : entry) }))} className="py-1 bg-gray-800 border border-gray-700 text-gray-300 rounded text-[8px] font-black uppercase disabled:opacity-30">Charge</button>
                                            {common && <button disabled={!drain?.current} onClick={() => setCharacter(prev => ({ ...prev, featureUsage: drainKey ? { ...prev.featureUsage, [drainKey]: { ...prev.featureUsage[drainKey], current: Math.max(0, Number(prev.featureUsage[drainKey].current) - 1) } } : prev.featureUsage, spellSlots: { ...prev.spellSlots, 1: { ...prev.spellSlots[1], current: Math.min(prev.spellSlots[1].max, prev.spellSlots[1].current + 1) } }, replicatedItems: made.filter(entry => entry !== name), choices: (prev.choices || []).map((choice: any) => choice.revertData?.isReplicatedItems ? { ...choice, value: made.filter(entry => entry !== name) } : choice), inventory: (prev.inventory || []).filter((entry: any) => (entry.sourcePlan || entry.name) !== name) }))} className="py-1 bg-gray-800 border border-gray-700 text-gray-300 rounded text-[8px] font-black uppercase disabled:opacity-30">Drain 1</button>}
                                            {!common && <button disabled={!drain?.current} onClick={() => setCharacter(prev => ({ ...prev, featureUsage: drainKey ? { ...prev.featureUsage, [drainKey]: { ...prev.featureUsage[drainKey], current: Math.max(0, Number(prev.featureUsage[drainKey].current) - 1) } } : prev.featureUsage, spellSlots: { ...prev.spellSlots, 2: { ...prev.spellSlots[2], current: Math.min(prev.spellSlots[2].max, prev.spellSlots[2].current + 1) } }, replicatedItems: made.filter(entry => entry !== name), choices: (prev.choices || []).map((choice: any) => choice.revertData?.isReplicatedItems ? { ...choice, value: made.filter(entry => entry !== name) } : choice), inventory: (prev.inventory || []).filter((entry: any) => (entry.sourcePlan || entry.name) !== name) }))} className="py-1 bg-gray-800 border border-gray-700 text-gray-300 rounded text-[8px] font-black uppercase disabled:opacity-30 col-span-2">Drain 2</button>}
                                        </div>}
                                    </div>
                                );
                            })}
                            {made.length < maxMade && plans.length > 0 && (
                                <select value="" onChange={e => { const target = e.target.value; if (!target) return; if (needsBasePlan(target)) { setPendingReplicate({ plan: target, oldName: null }); setPendingBase(''); } else { setMade([...made, target], null, target); } }} className="w-full bg-black/40 border border-dashed border-gray-700 rounded px-2 py-1.5 text-[9px] text-gray-400">
                                    <option value="">Replicate an item…</option>
                                    {plans.filter((plan: string) => !made.includes(plan)).map((plan: string) => <option key={plan} value={plan}>{plan}</option>)}
                                </select>
                            )}
                        </div>
                        {pendingReplicate && (
                            <div className="bg-dnd-gold/10 border border-dnd-gold/40 rounded-lg p-2 space-y-2">
                                <div className="text-[9px] font-bold text-dnd-gold uppercase">Choose base for {pendingReplicate.plan}</div>
                                {(() => {
                                    const plan = pendingReplicate.plan.toLowerCase();
                                    const wantedRarity = plan.includes('uncommon') ? 'uncommon' : plan.includes('rare') ? 'rare' : 'common';
                                    const openPlan = /common magic item|uncommon wondrous|rare wondrous/.test(plan);
                                    const choices = allEquipment.filter((entry: any) => {
                                        if (openPlan) {
                                            const wondrousOnly = plan.includes('wondrous');
                                            const category = String(entry.equipment_category?.name || entry.equipment_category || '').toLowerCase();
                                            return entry.is_magic === true && String(entry.rarity || '').toLowerCase() === wantedRarity && !/potion|scroll|cursed/i.test(String(entry.name || '')) && (!wondrousOnly || category.includes('wondrous'));
                                        }
                                        return !entry.is_magic && (plan.startsWith('weapon') ? !!entry.weapon_category : plan.startsWith('shield') ? String(entry.armor_category || '').toLowerCase().includes('shield') : !!entry.armor_category && !String(entry.armor_category || '').toLowerCase().includes('shield'));
                                    });
                                    if (choices.length === 0) return <div className="text-[9px] text-orange-400 bg-orange-950/20 border border-orange-900/40 rounded px-2 py-2">No matching {openPlan ? `${wantedRarity} magic items` : 'base items'} in the Armory. Add items to the Content Library first.</div>;
                                    return <select value={pendingBase} onChange={e => setPendingBase(e.target.value)} className="w-full bg-black/40 border border-gray-700 rounded px-2 py-1 text-[9px] text-white">
                                        <option value="">Select base item…</option>
                                        {choices.map((entry: any) => <option key={entry.index} value={entry.name}>{entry.name}</option>)}
                                    </select>;
                                })()}
                                <div className="flex gap-1">
                                    <button disabled={!pendingBase} onClick={() => { const next = pendingReplicate.oldName ? made.map(entry => entry === pendingReplicate.oldName ? pendingReplicate.plan : entry) : [...made, pendingReplicate.plan]; setMade(next, pendingReplicate.oldName, pendingReplicate.plan, false, pendingBase); setPendingReplicate(null); setPendingBase(''); }} className="flex-1 py-1 bg-dnd-gold text-black rounded text-[8px] font-black uppercase disabled:opacity-40">Make Item</button>
                                    <button onClick={() => { setPendingReplicate(null); setPendingBase(''); }} className="px-2 py-1 bg-gray-800 text-gray-400 rounded text-[8px] font-bold uppercase">Cancel</button>
                                </div>
                            </div>
                        )}
                        {canTinker && <div className="text-[9px] text-gray-500">Drain {drain ? `${drain.current} / ${drain.max}` : '0'} · Transmute {transmute ? `${transmute.current} / ${transmute.max}` : '0'}</div>}
                    </div>
                );
            }
            case 'bloodHunter': {
                const bh = (character.classes || []).find((cls: any) => cls.definition?.index === 'blood-hunter');
                if (!bh) return null;
                const bhRow = ((bh.definition as any)?.level_table || []).find((row: any) => row.level === bh.level);
                const hemocraftDie = bhRow?.class_specific?.hemocraft_die || '1d4';
                const hemocraftDC = 8 + prof + intMod;
                const riteChoice = (character.choices || []).find((choice: any) => /Crimson Rite/i.test(choice.label || ''));
                const knownRites = [...((Array.isArray(riteChoice?.value) ? riteChoice.value : []).length > 0 ? riteChoice.value : ['Rite of the Flame', 'Rite of the Frozen', 'Rite of the Storm'])];
                if (/ghostslayer/i.test(String(bh.subclass?.name || '')) && !knownRites.includes('Rite of the Dawn')) knownRites.push('Rite of the Dawn');
                const mutagenChoiceCard = (character.choices || []).find((choice: any) => /Mutagen/i.test(choice.label || ''));
                const knownMutagens = Array.isArray(mutagenChoiceCard?.value) ? mutagenChoiceCard.value : [];
                const weapons = (character.inventory || []).filter((item: any) => item.equipped && (item.weapon_category || item.damage));
                const riteWeapons = character.hybridForm ? [{ id: 'unarmed', name: 'Unarmed / Predatory Strikes' }, ...weapons] : weapons;
                const riteTypes: Record<string, string> = { 'Rite of the Flame': 'Fire', 'Rite of the Frozen': 'Cold', 'Rite of the Storm': 'Lightning', 'Rite of the Dead': 'Necrotic', 'Rite of the Oracle': 'Psychic', 'Rite of the Roar': 'Thunder', 'Rite of the Dawn': 'Radiant' };
                const mutagenUses = character.featureUsage?.['Mutagens'];
                const aetherUses = character.featureUsage?.['Aether Walk'];
                const brandUses = character.featureUsage?.['Brand of Castigation'];
                return (
                    <div key={widgetKey} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3 space-y-2`}>
                        <div className="flex justify-between items-center">
                            <h3 className="font-bold text-xs text-red-400 uppercase tracking-widest">Blood Hunter</h3>
                            <span className="text-[9px] text-gray-500 font-bold uppercase">Hemocraft {hemocraftDie} · DC {hemocraftDC}</span>
                        </div>
                        <div className="border-t border-gray-800 pt-2 space-y-1">
                            <div className="text-[9px] font-bold text-gray-500 uppercase">Crimson Rite</div>
                            {character.activeRite ? (
                                <div className="flex items-center justify-between bg-red-900/20 border border-red-900/40 rounded px-2 py-1">
                                    <span className="text-[10px] text-red-300 font-bold">{character.activeRite.name} · +{character.activeRite.die} {character.activeRite.damageType}</span>
                                    <button onClick={() => setCharacter(prev => ({ ...prev, activeRite: null, classFeatures: (prev.classFeatures || []).filter((feature: any) => feature.name !== 'Rite of the Dawn (Active)') }))} className="text-[8px] uppercase font-black text-red-400">End</button>
                                </div>
                            ) : (
                                <div className="grid grid-cols-[1fr_1fr_auto] gap-1">
                                    <select value={bloodRiteChoice} onChange={e => setBloodRiteChoice(e.target.value)} className="bg-black/40 border border-gray-700 rounded px-1 text-[8px] text-gray-300"><option value="">Rite…</option>{knownRites.map((rite: string) => <option key={rite} value={rite}>{rite}</option>)}</select>
                                    <select value={bloodRiteWeapon} onChange={e => setBloodRiteWeapon(e.target.value)} className="bg-black/40 border border-gray-700 rounded px-1 text-[8px] text-gray-300"><option value="">Weapon…</option>{riteWeapons.map((item: any) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
                                    <button disabled={!bloodRiteChoice || !bloodRiteWeapon} onClick={() => {
                                        const damageType = riteTypes[bloodRiteChoice] || 'Fire';
                                        const dieMax = parseInt(hemocraftDie.match(/d(\d+)/)?.[1] || '4');
                                        const selfDamage = 1 + Math.floor(Math.random() * dieMax);
                                        setCharacter(prev => {
                                            const features = (prev.classFeatures || []).filter((feature: any) => feature.name !== 'Rite of the Dawn (Active)');
                                            if (bloodRiteChoice === 'Rite of the Dawn') features.push({ index: 'rite-dawn-active', name: 'Rite of the Dawn (Active)', level: 3, source: 'Order of the Ghostslayer', desc: ['Resistance to necrotic while the rite is active.'], effects: [{ type: 'resistance', value: 'Necrotic' }] } as any);
                                            return { ...prev, currentHp: Math.max(0, Number(prev.currentHp) - selfDamage), activeRite: { name: bloodRiteChoice, damageType, die: hemocraftDie, weaponId: bloodRiteWeapon }, classFeatures: features };
                                        });
                                    }} className="px-2 py-1 bg-red-900/30 border border-red-800 text-red-300 rounded text-[8px] font-black uppercase disabled:opacity-30">Activate</button>
                                </div>
                            )}
                        </div>
                        <div className="border-t border-gray-800 pt-2 space-y-1">
                            <div className="text-[9px] font-bold text-gray-500 uppercase flex justify-between"><span>Brand of Castigation</span><span>{brandUses ? `${brandUses.current}/${brandUses.max}` : '0'}</span></div>
                            {character.brandTarget ? <div className="flex justify-between bg-purple-900/20 border border-purple-900/40 rounded px-2 py-1"><span className="text-[10px] text-purple-300">{character.brandTarget} · {Math.max(1, intMod) * (Number(bh.level) >= 13 ? 2 : 1)} psychic<br /><span className="text-[8px] text-purple-400">Order upgrade effects apply while branded.</span></span><button onClick={() => setCharacter(prev => ({ ...prev, brandTarget: '' }))} className="text-[8px] uppercase text-purple-400">End</button></div> : <div className="flex gap-1"><input value={brandName} onChange={e => setBrandName(e.target.value)} placeholder="Target name" className="flex-1 bg-black/40 border border-gray-700 rounded px-1 text-[9px] text-white" /><button disabled={!brandUses || brandUses.current <= 0} onClick={() => setCharacter(prev => ({ ...prev, brandTarget: brandName || 'Branded target', featureUsage: { ...prev.featureUsage, 'Brand of Castigation': { ...(prev.featureUsage['Brand of Castigation'] || { max: 1 }), current: Math.max(0, Number(prev.featureUsage['Brand of Castigation']?.current || 0) - 1) } } }))} className="px-2 py-1 bg-purple-900/30 border border-purple-800 text-purple-300 rounded text-[8px] font-black uppercase disabled:opacity-30">Brand</button></div>}
                        </div>
                        {/lycan/i.test(String(bh.subclass?.name || '')) && (
                            <div className="border-t border-gray-800 pt-2 flex items-center justify-between">
                                <span className="text-[9px] font-bold text-gray-500 uppercase">Hybrid Form {character.featureUsage?.['Hybrid Transformation'] ? `${character.featureUsage['Hybrid Transformation'].current}/${character.featureUsage['Hybrid Transformation'].max}` : ''}</span>
                                <button onClick={() => setCharacter(prev => {
                                    const next = !prev.hybridForm;
                                    const hybridUse = prev.featureUsage?.['Hybrid Transformation'];
                                    if (next && hybridUse && Number(hybridUse.current) <= 0) return prev;
                                    const bonus = Number(bh.level) >= 18 ? 3 : Number(bh.level) >= 11 ? 2 : 1;
                                    const features = (prev.classFeatures || []).filter((feature: any) => feature.name !== 'Hybrid Form (Active)');
                                    if (next) features.push({ index: 'hybrid-form-active', name: 'Hybrid Form (Active)', level: 3, source: 'Order of the Lycan', desc: ['Hybrid form benefits active.'], effects: [{ type: 'advantage', target: 'str_save' }, { type: 'advantage', target: 'str_checks' }, { type: 'bonus', target: 'melee_damage', value: bonus }, { type: 'bonus', target: 'ac', value: 1, condition: 'not:heavy_armor', conditions: ['not:heavy_armor'] }, { type: 'resistance', value: 'Bludgeoning' }, { type: 'resistance', value: 'Piercing' }, { type: 'resistance', value: 'Slashing' }] } as any);
                                    return { ...prev, hybridForm: next, classFeatures: features, featureUsage: next && hybridUse && Number(hybridUse.max) < 99 ? { ...prev.featureUsage, 'Hybrid Transformation': { ...hybridUse, current: Math.max(0, Number(hybridUse.current) - 1) } } : prev.featureUsage };
                                })} className={`px-2 py-1 rounded text-[8px] font-black uppercase border ${character.hybridForm ? 'bg-red-900/30 border-red-800 text-red-300' : 'bg-gray-800 border-gray-700 text-gray-400'}`}>{character.hybridForm ? 'End' : 'Transform'}</button>
                            </div>
                        )}
                        {character.hybridForm && <div className="text-[8px] text-orange-400">Bloodlust: start of turn below half HP — DC 8 or attack nearest creature.</div>}
                        {/ghostslayer/i.test(String(bh.subclass?.name || '')) && (
                            <div className="border-t border-gray-800 pt-2 flex items-center justify-between">
                                <span className="text-[9px] font-bold text-gray-500 uppercase">Aether Walk {aetherUses ? `${aetherUses.current}/${aetherUses.max}` : ''}</span>
                                <button disabled={!aetherUses || aetherUses.current <= 0} onClick={() => setCharacter(prev => ({ ...prev, aetherWalkActive: !prev.aetherWalkActive, featureUsage: prev.aetherWalkActive ? prev.featureUsage : { ...prev.featureUsage, 'Aether Walk': { ...prev.featureUsage['Aether Walk'], current: Math.max(0, Number(prev.featureUsage['Aether Walk'].current) - 1) } } }))} className={`px-2 py-1 rounded text-[8px] font-black uppercase border disabled:opacity-30 ${character.aetherWalkActive ? 'bg-blue-900/30 border-blue-800 text-blue-300' : 'bg-gray-800 border-gray-700 text-gray-400'}`}>{character.aetherWalkActive ? 'End' : 'Walk'}</button>
                            </div>
                        )}
                        {/mutant/i.test(String(bh.subclass?.name || '')) && (
                            <div className="border-t border-gray-800 pt-2 space-y-1">
                                <div className="text-[9px] font-bold text-gray-500 uppercase flex justify-between"><span>Mutagens</span><span>{mutagenUses ? `${mutagenUses.current}/${mutagenUses.max}` : '0'}</span></div>
                                <div className="flex gap-1"><select value={mutagenChoice} onChange={e => setMutagenChoice(e.target.value)} className="flex-1 bg-black/40 border border-gray-700 rounded px-1 text-[8px] text-gray-300"><option value="">Formula…</option>{knownMutagens.map((name: string) => <option key={name} value={name}>{name}</option>)}</select><button disabled={!mutagenChoice || !mutagenUses || mutagenUses.current <= 0} onClick={() => setCharacter(prev => {
                                    const scoreBoost = Number(bh.level) >= 18 ? 5 : Number(bh.level) >= 11 ? 4 : 3;
                                    const mutagenEffects: any = {
                                        Aether: [{ type: 'bonus', target: 'fly_speed', value: 20 }, { type: 'disadvantage', target: 'str_checks' }, { type: 'disadvantage', target: 'dex_checks' }],
                                        Alluring: [{ type: 'advantage', target: 'cha_checks' }, { type: 'disadvantage', target: 'initiative' }],
                                        Celerity: [{ type: 'bonus', target: 'dex', value: scoreBoost, max: 20 + scoreBoost }, { type: 'disadvantage', target: 'wis_save' }],
                                        Conversant: [{ type: 'advantage', target: 'int_checks' }, { type: 'disadvantage', target: 'wis_checks' }],
                                        Cruelty: [{ type: 'feature', name: 'Cruelty', value: 1 }, { type: 'disadvantage', target: 'int_save' }, { type: 'disadvantage', target: 'wis_save' }, { type: 'disadvantage', target: 'cha_save' }],
                                        Deftness: [{ type: 'advantage', target: 'dex_checks' }, { type: 'disadvantage', target: 'wis_checks' }],
                                        Gelid: [{ type: 'resistance', value: 'Cold' }, { type: 'vulnerability', value: 'Fire' }],
                                        Impermeable: [{ type: 'resistance', value: 'Piercing' }, { type: 'vulnerability', value: 'Slashing' }],
                                        Mobility: [{ type: 'immunity', value: 'Grappled' }, { type: 'immunity', value: 'Restrained' }, { type: 'disadvantage', target: 'str_checks' }],
                                        Nighteye: [{ type: 'sense', sense: 'darkvision', value: 60 }, { type: 'disadvantage', target: 'sunlight_attacks' }],
                                        Percipient: [{ type: 'advantage', target: 'wis_checks' }, { type: 'disadvantage', target: 'cha_checks' }],
                                        Potency: [{ type: 'bonus', target: 'str', value: scoreBoost, max: 20 + scoreBoost }, { type: 'disadvantage', target: 'dex_save' }],
                                        Precision: [{ type: 'crit_range', value: 19 }, { type: 'disadvantage', target: 'str_save' }],
                                        Rapidity: [{ type: 'bonus', target: 'speed', value: Number(bh.level) >= 15 ? 15 : 10 }, { type: 'disadvantage', target: 'int_checks' }],
                                        Reconstruction: [{ type: 'bonus', target: 'speed', value: -10 }],
                                        Sagacity: [{ type: 'bonus', target: 'int', value: scoreBoost, max: 20 + scoreBoost }, { type: 'disadvantage', target: 'cha_save' }],
                                        Shielded: [{ type: 'resistance', value: 'Slashing' }, { type: 'vulnerability', value: 'Bludgeoning' }],
                                        Unbreakable: [{ type: 'resistance', value: 'Bludgeoning' }, { type: 'vulnerability', value: 'Piercing' }],
                                        Vermillion: [{ type: 'resource_bonus', resource: 'Blood Maledict', value: 1 }, { type: 'disadvantage', target: 'death_saves' }],
                                    };
                                    const features = (prev.classFeatures || []).filter((feature: any) => feature.name !== `Mutagen: ${mutagenChoice}`);
                                    features.push({ index: `mutagen-${mutagenChoice.toLowerCase()}`, name: `Mutagen: ${mutagenChoice}`, level: 3, source: 'Order of the Mutant', desc: ['Active mutagen.'], effects: mutagenEffects[mutagenChoice] || [] } as any);
                                    const featureUsage: any = { ...prev.featureUsage, 'Mutagens': { ...prev.featureUsage['Mutagens'], current: Math.max(0, Number(prev.featureUsage['Mutagens'].current) - 1) } };
                                    if (/vermillion/i.test(mutagenChoice) && featureUsage['Blood Maledict']) featureUsage['Blood Maledict'] = { ...featureUsage['Blood Maledict'], max: Number(featureUsage['Blood Maledict'].max) + 1, current: Number(featureUsage['Blood Maledict'].current) + 1 };
                                    return { ...prev, activeMutagens: [...(prev.activeMutagens || []), mutagenChoice], classFeatures: features, featureUsage };
                                })} className="px-2 py-1 bg-gray-800 border border-gray-700 text-gray-300 rounded text-[8px] font-black uppercase disabled:opacity-30">Consume</button></div>
                                {(character.activeMutagens || []).map(name => <div key={name} className="flex justify-between bg-gray-800/40 rounded px-2 py-0.5"><span className="text-[8px] text-gray-300">{name}</span><span className="text-[8px] text-gray-500">active</span></div>)}
                                {(character.activeMutagens || []).length > 0 && <button onClick={() => setCharacter(prev => { const hadVermillion = (prev.activeMutagens || []).some(name => /vermillion/i.test(name)); const featureUsage = hadVermillion && prev.featureUsage['Blood Maledict'] ? { ...prev.featureUsage, 'Blood Maledict': { ...prev.featureUsage['Blood Maledict'], max: Math.max(1, Number(prev.featureUsage['Blood Maledict'].max) - 1), current: Math.max(0, Math.min(Number(prev.featureUsage['Blood Maledict'].max) - 1, Number(prev.featureUsage['Blood Maledict'].current))) } } : prev.featureUsage; return { ...prev, activeMutagens: [], classFeatures: (prev.classFeatures || []).filter((feature: any) => !/^Mutagen:/.test(String(feature.name || ''))), featureUsage }; })} className="w-full py-1 bg-gray-800 border border-gray-700 rounded text-[8px] font-black uppercase text-gray-400">Flush Mutagens</button>}
                            </div>
                        )}
                    </div>
                );
            }
            case 'pugilistHound': {
                const pug = (character.classes || []).find((cls: any) => cls.definition?.index === 'pugilist');
                const pugLevel = Number(pug?.level || 0);
                if (!/dog\s*&\s*hound/i.test(String(pug?.subclass?.name || ''))) return null;
                const hound = character.pugilistHound;
                const dire = pugLevel >= 17;
                const houndMax = (dire ? 37 : 11) + Math.max(0, pugLevel - (dire ? 17 : 3)) * 5;
                const houndAc = (dire ? 14 : 13) + prof;
                const biteHit = prof + (dire ? 5 : 4);
                const biteDamage = `${dire ? '2d6' : '1d6'}+${(dire ? 3 : 2) + prof}`;
                return (
                    <div key={widgetKey} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3`}>
                        <div className="flex justify-between items-center mb-2">
                            <h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest">Pugilist Hound</h3>
                            <button onClick={() => setCharacter(prev => ({ ...prev, pugilistHound: prev.pugilistHound ? null : { hp: houndMax, maxHp: houndMax } }))} className="text-[9px] uppercase font-bold border border-gray-600 px-2 py-0.5 rounded text-gray-400">{hound ? 'Dismiss' : 'Summon'}</button>
                        </div>
                        {hound ? (
                            <div className="space-y-2">
                                <div className="flex justify-between text-[10px] text-gray-400"><span>Wolf · Medium</span><span>AC {houndAc}</span></div>
                                <div className="flex items-center gap-1.5">
                                    <input type="number" value={houndHpDelta} onChange={e => setHoundHpDelta(Math.max(1, Number(e.target.value) || 1))} className="w-12 bg-black/40 border border-gray-700 rounded px-1 py-0.5 text-[10px] text-white" />
                                    <button onClick={() => setCharacter(prev => {
                                        const h = prev.pugilistHound;
                                        if (!h) return prev;
                                        const temp = Number((h as any).tempHp || 0);
                                        const absorbed = Math.min(temp, houndHpDelta);
                                        const remaining = houndHpDelta - absorbed;
                                        return { ...prev, pugilistHound: { ...h, tempHp: temp - absorbed, hp: Math.max(0, h.hp - remaining) } };
                                    })} className="px-2 h-6 rounded bg-red-900/30 text-red-400 text-[9px] font-bold uppercase">Damage</button>
                                    <span className="text-sm font-bold text-white">{hound.hp}/{hound.maxHp}{Number((hound as any).tempHp || 0) > 0 ? ` + ${(hound as any).tempHp} temp` : ''}</span>
                                    <button onClick={() => setCharacter(prev => ({ ...prev, pugilistHound: prev.pugilistHound ? { ...prev.pugilistHound, hp: Math.min(prev.pugilistHound.maxHp, prev.pugilistHound.hp + houndHpDelta) } : null }))} className="px-2 h-6 rounded bg-green-900/30 text-green-400 text-[9px] font-bold uppercase">Heal</button>
                                </div>
                                <button onClick={() => { roll(`1d20${formatModifier(biteHit)}`, 'Hound Bite Attack'); roll(biteDamage, 'Hound Bite Damage'); }} className="w-full py-1.5 bg-gray-800 border border-gray-700 rounded text-[9px] font-black uppercase text-gray-300">Bite ({formatModifier(biteHit)}, {biteDamage})</button>
                                <div className="grid grid-cols-2 gap-1">
                                    {['Attack','Dash','Disengage','Dodge','Help'].map(command => <button key={command} onClick={() => setSelectedDetail({ name: `Command Hound: ${command}`, desc: [`The hound uses ${command}.`] } as any)} className="py-1 bg-gray-800 border border-gray-700 rounded text-[8px] font-bold uppercase text-gray-400">{command}</button>)}
                                    <button onClick={() => { roll(`1d20${formatModifier(biteHit)}`, 'Coordinated Attack Bite'); roll(biteDamage, 'Coordinated Attack Damage'); }} className="py-1 bg-dnd-gold/10 border border-dnd-gold/40 rounded text-[8px] font-bold uppercase text-dnd-gold">Coordinated</button>
                                </div>
                            </div>
                        ) : <div className="text-center py-3 text-[10px] text-gray-600 italic">No hound summoned.</div>}
                    </div>
                );
            }
            case 'mapHolders': {
                const isCartographer = /cartographer/i.test(String(character.classes?.[0]?.subclass?.name || ''));
                if (!isCartographer) return null;
                const count = Number(character.mapHolders || 0);
                const maxMapHolders = Math.max(1, intMod);
                return (
                    <div key={widgetKey} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3`}>
                        <div className="flex justify-between items-center mb-2">
                            <h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest">Map Holders</h3>
                            <span className="text-[9px] text-gray-500 font-bold uppercase">Cartographer</span>
                        </div>
                        <div className="flex items-center justify-between">
                            <button onClick={() => setCharacter(prev => {
                                const entries = (prev.inventory || []).map((item: any) => item.name === 'Map Holder' ? { ...item, quantity: Number(item.quantity || 1) - 1 } : item).filter((item: any) => item.name !== 'Map Holder' || Number(item.quantity || 0) > 0);
                                return { ...prev, mapHolders: Math.max(0, Number(prev.mapHolders || 0) - 1), inventory: entries };
                            })} className="w-8 h-8 rounded bg-gray-800 text-white text-lg">−</button>
                            <span className="text-2xl font-black text-white">{count}</span>
                            <button disabled={count >= maxMapHolders} onClick={() => setCharacter(prev => {
                                const items = [...(prev.inventory || [])];
                                const holderIndex = items.findIndex((item: any) => item.name === 'Map Holder');
                                if (holderIndex >= 0) items[holderIndex] = { ...items[holderIndex], quantity: Number(items[holderIndex].quantity || 0) + 1 };
                                else items.push({ id: 'map-holder', name: 'Map Holder', quantity: 1, weight: 0, equipped: false, attuned: false });
                                return { ...prev, mapHolders: Number(prev.mapHolders || 0) + 1, inventory: items };
                            })} className="w-8 h-8 rounded bg-dnd-gold text-black text-lg disabled:opacity-30">+</button>
                        </div>
                        <p className="text-[9px] text-gray-500 mt-2">Max {maxMapHolders}. Portal Jump can target a map holder within 30 ft.</p>
                    </div>
                );
            }
            case 'steelDefender':
                const isBattleSmith = hasUiWidget(character, 'steelDefender');
                if (!isBattleSmith) return null;
                const defender = character.activeSteelDefender;
                return (
                    <div
                        key={widgetKey}
                        className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3 relative group cursor-pointer hover:border-orange-400 transition-colors`}
                        onClick={() => {
                            if (defender) {
                                setViewingCompanion({
                                    name: 'Steel Defender',
                                    type: 'construct',
                                    size: 'Medium',
                                    ac: 12 + intMod,
                                    hp: defender.hp,
                                    maxHp: defender.maxHp,
                                    speed: '40 ft.',
                                    abilities: { str: 14, dex: 12, con: 14, int: 4, wis: 10, cha: 6 },
                                    traits: [
                                        { name: 'Vigilant', desc: 'The defender can\'t be surprised.' }
                                    ],
                                    actions: [
                                        { name: 'Force-Empowered Rend', desc: `Melee Weapon Attack: +${spellAttack} to hit, reach 5 ft., one target. Hit: 1d8 + 2 + ${intMod} force damage.` },
                                        { name: 'Repair (3/Day)', desc: 'The magical mechanisms inside the defender restore 2d8 + PB hit points to itself or to one construct or object within 5 feet of it.' },
                                        { name: 'Deflect Attack (Reaction)', desc: 'The defender imposes disadvantage on the attack roll of one creature it can see that is within 5 feet of it, provided the attack roll is against a creature other than the defender.' }
                                    ]
                                });
                            }
                        }}
                    >
                         <div className="flex justify-between items-center mb-2">
                             <h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest flex items-center gap-2">Steel Defender</h3>
                             <button onClick={(e) => { e.stopPropagation(); setShowSteelDefenderModal(true); }} className="text-[10px] uppercase font-bold text-gray-500 hover:text-white border border-gray-600 bg-black/40 px-2 py-0.5 rounded transition-colors">{defender ? 'Manage' : 'Summon'}</button>
                         </div>
                         {defender ? (
                             <div className="space-y-3">
                                 <div className="flex justify-between items-start">
                                     <div>
                                         <div className="font-bold text-white text-sm">Automaton Companion</div>
                                         <div className="text-[9px] text-gray-500 uppercase">Medium Construct</div>
                                     </div>
                                     <button onClick={(e) => { e.stopPropagation(); setCharacter(p => ({ ...p, activeSteelDefender: null })); }} className="text-gray-500 hover:text-red-500">&times;</button>
                                 </div>
                                 <div className="grid grid-cols-2 gap-2 text-center bg-gray-800/40 rounded p-2">
                                     <div><div className="text-[9px] text-gray-500 uppercase">AC</div><div className="text-white font-bold text-sm">{12 + intMod}</div></div>
                                     <div className="cursor-pointer" onClick={(e) => {
                                         e.stopPropagation();
                                         const dmg = prompt("Enter damage taken by defender:");
                                         if(dmg) {
                                             const newHp = Math.max(0, defender.hp - parseInt(dmg));
                                             if (newHp === 0) setCharacter(p => ({ ...p, activeSteelDefender: null }));
                                             else setCharacter(p => ({ ...p, activeSteelDefender: { ...defender, hp: newHp } }));
                                         }
                                     }}>
                                         <div className="text-[9px] text-gray-500 uppercase">HP</div>
                                         <div className="text-orange-400 font-bold text-sm">{defender.hp}/{defender.maxHp}</div>
                                     </div>
                                 </div>
                                 <div className="text-[9px] text-gray-500">Speed 40 ft. · Saves +{prof + 2} · Immune to poison, charmed, exhaustion · Deflect Attack reaction</div>
                                 <div className="flex items-center gap-2">
                                     <div className="flex flex-col"><span className="text-[8px] text-gray-500 uppercase">Amount</span><input type="number" value={defenderHpDelta} onChange={e => setDefenderHpDelta(Math.max(1, Number(e.target.value) || 1))} className="w-14 bg-black/40 border border-gray-700 rounded px-2 py-1 text-[10px] text-white" /></div>
                                     <button onClick={(e) => { e.stopPropagation(); setCharacter(p => { const d = p.activeSteelDefender; return d ? { ...p, activeSteelDefender: { ...d, hp: Math.max(0, d.hp - defenderHpDelta) } } : p; }); }} className="flex-1 py-1.5 bg-red-900/20 border border-red-900/50 text-red-400 rounded text-[9px] font-bold uppercase">Damage</button>
                                     <button onClick={(e) => { e.stopPropagation(); setCharacter(p => { const d = p.activeSteelDefender; return d ? { ...p, activeSteelDefender: { ...d, hp: Math.min(d.maxHp, d.hp + defenderHpDelta) } } : p; }); }} className="flex-1 py-1.5 bg-green-900/20 border border-green-900/50 text-green-400 rounded text-[9px] font-bold uppercase">Heal</button>
                                 </div>
                                 <button
                                    onClick={(e) => { e.stopPropagation(); roll(`1d20${formatModifier(spellAttack)}`, 'Steel Defender Rend Attack'); roll(`1d8${formatModifier(2 + intMod)}`, 'Force-Empowered Rend Damage'); }}
                                    className="w-full py-1.5 bg-gray-800 border border-gray-700 text-gray-300 rounded text-[10px] font-bold uppercase hover:bg-gray-700 transition-colors"
                                 >
                                     Force-Empowered Rend
                                 </button>
                                 <div className="grid grid-cols-2 gap-2">
                                     <button onClick={(e) => { e.stopPropagation(); const key = Object.keys(character.featureUsage || {}).find(k => /steel defender: repair/i.test(k)); const usage = key ? character.featureUsage[key] : null; if (usage && usage.current > 0) { setCharacter(p => ({ ...p, featureUsage: { ...p.featureUsage, [key!]: { ...usage, current: usage.current - 1 } } })); roll(`2d8+${prof}`, 'Steel Defender Repair', (result) => { setCharacter(p => { const d = p.activeSteelDefender; return d ? { ...p, activeSteelDefender: { ...d, hp: Math.min(d.maxHp, d.hp + result.total) } } : p; }); }); } }} className="py-1.5 bg-gray-800 border border-gray-700 text-gray-300 rounded text-[9px] font-bold uppercase">Repair ({(() => { const k = Object.keys(character.featureUsage || {}).find(key => /steel defender: repair/i.test(key)); return k ? character.featureUsage[k].current : 0; })()})</button>
                                     <button onClick={(e) => { e.stopPropagation(); setSelectedDetail({ name: 'Deflect Attack', desc: ['Reaction: impose disadvantage on an attack against another creature within 5 ft.'] } as any); roll(`1d4${formatModifier(intMod)}`, 'Deflect Attack'); }} className="py-1.5 bg-gray-800 border border-gray-700 text-gray-300 rounded text-[9px] font-bold uppercase">Deflect</button>
                                 </div>
                             </div>
                         ) : <div className="text-center py-4 text-gray-600 italic text-[10px]">No defender active.</div>}
                    </div>
                );
            case 'eldritchCannon':
                const cannon = character.activeEldritchCannon;
                if (!cannon) {
                    return (
                        <div key={widgetKey} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3`}>
                            <div className="flex justify-between items-center mb-2">
                                <h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest">Eldritch Cannon</h3>
                                <span className="text-[9px] uppercase text-gray-500 font-bold">Artillerist</span>
                            </div>
                            <p className="text-[10px] text-gray-500 mb-3">No cannon active.</p>
                            <button onClick={() => setShowEldritchCannonModal(true)} className="w-full py-2 bg-dnd-gold/15 border border-dnd-gold/40 text-dnd-gold text-[10px] font-black uppercase rounded hover:bg-dnd-gold hover:text-black transition-colors">
                                {Number(character.featureUsage?.['Eldritch Cannon']?.current || 0) > 0 || !character.eldritchCannonFreebieUsed ? 'Create (free use ready)' : 'Create (spend slot)'}
                            </button>
                        </div>
                    );
                }
                return (
                    <div
                        key={widgetKey}
                        className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3 relative group cursor-pointer`}
                        onClick={() => {
                            if (cannon) {
                                setViewingCompanion({
                                    name: cannon.type,
                                    type: 'object',
                                    size: cannon.size,
                                    ac: 18,
                                    hp: cannon.hp,
                                    maxHp: cannon.maxHp,
                                    speed: '15 ft. (Walk/Climb)',
                                    actions: [
                                        cannon.type === 'Flamethrower' ? { name: 'Flamethrower', desc: 'The cannon exhales fire in an adjacent 15-foot cone. Each creature in that area must make a Dexterity saving throw against your spell save DC, taking 3d8 fire damage on a failed save or half as much damage on a successful one.' } :
                                        cannon.type === 'Force Ballista' ? { name: 'Force Ballista', desc: 'Make a ranged spell attack, originating from the cannon, at one creature or object within 120 feet of it. On a hit, the target takes 3d8 force damage, and if the target is a creature, it is pushed up to 5 feet away from the cannon.' } :
                                        { name: 'Protector', desc: 'The cannon emits a burst of positive energy that grants itself and each creature of your choice within 10 feet of it a number of temporary hit points equal to 1d8 + your Intelligence modifier (minimum of +1).' },
                                        { name: 'Detonate (Action)', desc: 'As an action, you can command the cannon to detonate. Each creature within 20 feet of it must make a Dexterity saving throw against your spell save DC, taking 3d8 force damage on a failed save or half as much on a successful one. The cannon is destroyed.' }
                                    ]
                                });
                            }
                        }}
                    >
                         <div className="flex justify-between items-center mb-2">
                             <h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest">Eldritch Cannon</h3>
                         </div>
                         {cannon ? (
                             <div className="space-y-3">
                                 <div className="flex justify-between items-start">
                                     <div>
                                         <div className="font-bold text-white text-sm">{String(cannon.type) === 'Defender' ? 'Protector' : cannon.type}</div>
                                         <div className="text-[9px] text-gray-500 uppercase">{cannon.size} Object</div>
                                     </div>
                                     <button onClick={(e) => { e.stopPropagation(); dismissEldritchCannon(); }} className="text-gray-500 hover:text-red-500">&times;</button>
                                 </div>
                                 <div className="flex items-center gap-2 bg-gray-800/40 rounded p-2 overflow-hidden">
                                     <div className="flex-1 text-center border-r border-gray-700/50">
                                         <div className="text-[9px] text-gray-500 uppercase leading-none mb-1">AC</div>
                                         <div className="text-white font-bold text-sm">18</div>
                                     </div>
                                     <div className="flex-[2] flex items-center justify-center gap-3">
                                         <button onClick={(e) => {
                                             e.stopPropagation();
                                             const cur = character.activeEldritchCannon;
                                             if (cur) setCharacter(p => ({ ...p, activeEldritchCannon: { ...cur, hp: Math.max(0, cur.hp - 1) } }));
                                         }} className="w-5 h-5 flex items-center justify-center bg-red-900/30 text-red-400 rounded-full hover:bg-red-900/50 transition-colors">&minus;</button>
                                         <div className="text-center">
                                             <div className="text-[9px] text-gray-500 uppercase leading-none mb-1">HP</div>
                                             <div className="text-dnd-gold font-bold text-sm leading-none">{cannon.hp}/{cannon.maxHp}</div>
                                         </div>
                                         <button onClick={(e) => {
                                             e.stopPropagation();
                                             const cur = character.activeEldritchCannon;
                                             if (cur) setCharacter(p => ({ ...p, activeEldritchCannon: { ...cur, hp: Math.min(cur.maxHp, cur.hp + 1) } }));
                                         }} className="w-5 h-5 flex items-center justify-center bg-green-900/30 text-green-400 rounded-full hover:bg-green-900/50 transition-colors">+</button>
                                     </div>
                                 </div>
                                 <div className="grid grid-cols-2 gap-2">
                                     <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            if(cannon.type === 'Flamethrower') roll('3d8', 'Flamethrower Fire Damage');
                                            else if(cannon.type === 'Force Ballista') { roll(`1d20${spellAttackStr}`, 'Force Ballista Attack'); roll('3d8', 'Force Ballista Damage'); }
                                            else { roll('1d8' + formatModifier(spellMod), 'Protector Temp HP Pulse', (result) => setCharacter(prev => ({ ...prev, tempHp: Math.max(Number(prev.tempHp || 0), result.total) }))); }
                                        }}
                                        className="py-1.5 bg-gray-800 border border-gray-700 text-gray-300 rounded text-[10px] font-bold uppercase hover:border-dnd-gold transition-colors"
                                     >
                                         Activate
                                     </button>
                                     <button
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            roll('3d8', 'Detonate Explosion Damage');
                                            dismissEldritchCannon();
                                        }}
                                        className="py-1.5 bg-red-900/20 border border-red-900 text-red-500 rounded text-[10px] font-bold uppercase hover:bg-red-900/40 transition-colors"
                                     >
                                         Detonate
                                     </button>
                                 </div>
                             </div>
                         ) : <div className="text-center py-4 text-gray-600 italic text-[10px]">No cannon summoned.</div>}
                    </div>
                );
            case 'familiar':
                return (
                    <div key={widgetKey} onClick={() => character.activeFamiliar?.creature && setViewingFamiliar(character.activeFamiliar.creature)} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3 relative group ${character.activeFamiliar ? 'cursor-pointer hover:border-pink-400 transition-colors' : ''}`}>
                         <div className="flex justify-between items-center mb-2">
                             <h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest flex items-center gap-2">Familiar</h3>
                             <button onClick={(e) => { e.stopPropagation(); setCreatureModalMode('familiar'); setShowCreatureModal(true); }} className="text-[10px] uppercase font-bold text-gray-400 hover:text-white border border-gray-600 bg-black/40 px-2 py-0.5 rounded transition-colors">Manage</button>
                         </div>
                         {character.activeFamiliar?.creature ? (
                             <div className="space-y-2">
                                 <div className="flex justify-between items-start"><div className="font-bold text-white">{character.activeFamiliar.creature.name}</div><div className="text-[10px] text-gray-400">{character.activeFamiliar.creature.size} {character.activeFamiliar.creature.type}</div></div>
                                 <div className="grid grid-cols-3 gap-1 text-center bg-gray-800/50 rounded p-1">
                                     <div><div className="text-[9px] text-gray-500 uppercase">AC</div><div className="text-white font-bold text-sm">{character.activeFamiliar.creature.ac}</div></div>
                                     <div className="flex flex-col items-center">
                                         <div className="text-[9px] text-gray-500 uppercase">HP</div>
                                         <div className="flex items-center gap-1">
                                             <button onClick={(e) => { e.stopPropagation(); handleCreatureHpChange('familiar', -1); }} className="w-4 h-4 flex items-center justify-center bg-red-900/30 text-red-400 rounded hover:bg-red-900/50">-</button>
                                             <div className="text-white font-bold text-sm">{character.activeFamiliar.currentHp}</div>
                                             <button onClick={(e) => { e.stopPropagation(); handleCreatureHpChange('familiar', 1); }} className="w-4 h-4 flex items-center justify-center bg-green-900/30 text-green-400 rounded hover:bg-green-900/50">+</button>
                                         </div>
                                     </div>
                                     <div><div className="text-[9px] text-gray-500 uppercase">Spd</div><div className="text-white font-bold text-[10px] leading-tight mt-0.5">{character.activeFamiliar.creature.speed.replace(' ft.', '')}</div></div>
                                 </div>
                                 <div className="text-[10px] text-gray-400 space-y-1">{character.activeFamiliar.creature.senses && <div><span className="font-bold text-gray-500">Senses:</span> {character.activeFamiliar.creature.senses}</div>}{character.activeFamiliar.creature.actions?.length > 0 && (<div><span className="font-bold text-gray-500 block">Actions:</span>{character.activeFamiliar.creature.actions.map(a => (<div key={a.name} className="truncate pl-1">• {a.name}</div>))}</div>)}</div>
                             </div>
                         ) : <div className="text-center py-4 text-gray-600 italic text-xs">No familiar summoned.</div>}
                    </div>
                );
            case 'wildshape':
                if (!character.activeWildShape) return null;
                return (
                    <div key={widgetKey} onClick={() => character.activeWildShape?.creature && setViewingWildShape(character.activeWildShape.creature)} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3 relative group ${character.activeWildShape ? 'cursor-pointer hover:border-dnd-gold transition-colors' : ''}`}>
                         <div className="flex justify-between items-center mb-2">
                             <h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest flex items-center gap-2">Wild Shape</h3>
                             <div className="flex gap-1">
                                 <button onClick={(e) => { e.stopPropagation(); setCreatureModalMode('wildshape'); setShowCreatureModal(true); }} className="text-[10px] uppercase font-bold text-gray-400 hover:text-white border border-gray-600 bg-black/40 px-2 py-0.5 rounded transition-colors">Manage</button>
                                 {character.activeWildShape && (
                                     <button onClick={(e) => { e.stopPropagation(); handleWildShapeRevert(); }} title="Revert Form" className="text-[10px] text-red-400 hover:text-white border border-red-900/50 bg-red-900/20 px-1.5 py-0.5 rounded transition-colors">✕</button>
                                 )}
                             </div>
                         </div>
                        {character.activeWildShape?.creature ? (
                             <div className="space-y-2">
                                 <div className="flex justify-between items-start"><div className="font-bold text-white">{character.activeWildShape.creature.name}</div><div className="text-[10px] text-gray-400">{character.activeWildShape.creature.size} {character.activeWildShape.creature.type}</div></div>
                                 <div className="grid grid-cols-3 gap-1 text-center bg-gray-800/50 rounded p-1">
                                     <div><div className="text-[9px] text-gray-500 uppercase">AC</div><div className="text-white font-bold text-sm">{acValue}</div></div>
                                     <div className="flex flex-col items-center">
                                         <div className="text-[9px] text-gray-500 uppercase">Temp HP</div>
                                         <div className="flex items-center gap-1">
                                             <button onClick={(e) => { e.stopPropagation(); handleCreatureHpChange('wildshape', -1); }} className="w-4 h-4 flex items-center justify-center bg-red-900/30 text-red-400 rounded hover:bg-red-900/50">-</button>
                                             <div className="text-white font-bold text-sm">{character.activeWildShape.currentHp}<span className="text-[9px] text-gray-500">/{character.activeWildShape.maxHp}</span></div>
                                             <button onClick={(e) => { e.stopPropagation(); handleCreatureHpChange('wildshape', 1); }} className="w-4 h-4 flex items-center justify-center bg-green-900/30 text-green-400 rounded hover:bg-green-900/50">+</button>
                                         </div>
                                     </div>
                                     <div><div className="text-[9px] text-gray-500 uppercase">Spd</div><div className="text-white font-bold text-[10px] leading-tight mt-0.5">{character.activeWildShape.creature.speed.replace(' ft.', '')}</div></div>
                                 </div>
                                 <div className="text-[10px] text-gray-400 space-y-1">{character.activeWildShape.creature.actions?.length > 0 && (<div><span className="font-bold text-gray-500 block">Actions:</span>{character.activeWildShape.creature.actions.map(a => (<div key={a.name} className="truncate pl-1">• {a.name}</div>))}</div>)}</div>
                                 <label className="flex items-center gap-2 text-[9px] text-gray-500 uppercase font-bold tracking-wider cursor-pointer" onClick={(e) => e.stopPropagation()}>
                                     <input
                                         type="checkbox"
                                         checked={character.wildShapeGearWorks !== false}
                                         onChange={(e) => setCharacter(prev => ({ ...prev, wildShapeGearWorks: e.target.checked }))}
                                         className="accent-dnd-gold"
                                     />
                                     Gear bonuses apply
                                 </label>
                             </div>
                        ) : null}
                    </div>
                );
            case 'polymorph':
                if (!character.activePolymorph) return null;
                return (
                    <div key={widgetKey} onClick={() => character.activePolymorph?.creature && setViewingWildShape(character.activePolymorph.creature)} className={`${WIDGET_BG} border border-purple-900/30 rounded-lg p-3 relative group ${character.activePolymorph ? 'cursor-pointer hover:border-purple-400 transition-colors' : ''}`}>
                         <div className="flex justify-between items-center mb-2">
                             <h3 className="font-bold text-xs text-purple-400 uppercase tracking-widest flex items-center gap-2">Polymorph</h3>
                             <button onClick={(e) => { e.stopPropagation(); setCreatureModalMode('polymorph'); setShowCreatureModal(true); }} className="text-[10px] uppercase font-bold text-gray-400 hover:text-white border border-gray-600 bg-black/40 px-2 py-0.5 rounded transition-colors">Manage</button>
                         </div>
                         {character.activePolymorph?.creature ? (
                             <div className="space-y-2">
                                 <div className="flex justify-between items-start"><div className="font-bold text-white">{character.activePolymorph.creature.name}</div><div className="text-[10px] text-gray-400">{character.activePolymorph.creature.size} {character.activePolymorph.creature.type}</div></div>
                                 <div className="grid grid-cols-3 gap-1 text-center bg-gray-800/50 rounded p-1">
                                     <div><div className="text-[9px] text-gray-500 uppercase">AC</div><div className="text-white font-bold text-sm">{character.activePolymorph.creature.ac}</div></div>
                                     <div className="flex flex-col items-center">
                                         <div className="text-[9px] text-gray-500 uppercase">HP</div>
                                         <div className="flex items-center gap-1">
                                             <button onClick={(e) => { e.stopPropagation(); handleCreatureHpChange('polymorph', -1); }} className="w-4 h-4 flex items-center justify-center bg-red-900/30 text-red-400 rounded hover:bg-red-900/50">-</button>
                                             <div className="text-white font-bold text-sm">{character.activePolymorph.currentHp}</div>
                                             <button onClick={(e) => { e.stopPropagation(); handleCreatureHpChange('polymorph', 1); }} className="w-4 h-4 flex items-center justify-center bg-green-900/30 text-green-400 rounded hover:bg-green-900/50">+</button>
                                         </div>
                                     </div>
                                     <div><div className="text-[9px] text-gray-500 uppercase">Spd</div><div className="text-white font-bold text-[10px] leading-tight mt-0.5">{character.activePolymorph.creature.speed.replace(' ft.', '')}</div></div>
                                 </div>
                                 <div className="text-[10px] text-gray-400 space-y-1">{character.activePolymorph.creature.actions?.length > 0 && (<div><span className="font-bold text-gray-500 block">Actions:</span>{character.activePolymorph.creature.actions.map(a => (<div key={a.name} className="truncate pl-1">• {a.name}</div>))}</div>)}</div>
                             </div>
                         ) : <div className="text-center py-4 text-gray-600 italic text-xs">Not polymorphed.</div>}
                    </div>
                );
            case 'concentration':
                 const bonusStr = conSaveBonus >= 0 ? `+${conSaveBonus}` : `${conSaveBonus}`;
                 return (
                    <div key={widgetKey} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3 relative overflow-hidden group`}>
                        <div className="flex justify-between items-center mb-2">
                            <h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest flex items-center gap-2">Trackers</h3>
                            <button
                                onClick={() => setShowAddTracker(!showAddTracker)}
                                className="w-5 h-5 flex items-center justify-center text-gray-400 hover:text-dnd-gold border border-gray-700 hover:border-dnd-gold rounded transition-all"
                                title="Add Custom Tracker"
                            >
                                +
                            </button>
                        </div>

                        {showAddTracker && (
                            <div className="mb-3 p-2 bg-black/40 border border-gray-700 rounded animate-in slide-in-from-top-2">
                                <div className="space-y-2">
                                    <input
                                        type="text"
                                        placeholder="Tracker Name (e.g. Rage)"
                                        className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-xs text-white focus:border-dnd-gold outline-none"
                                        value={newTrackerName}
                                        onChange={(e) => setNewTrackerName(e.target.value)}
                                        autoFocus
                                    />
                                    <input
                                        type="text"
                                        placeholder="Value (optional)"
                                        className="w-full bg-gray-900 border border-gray-700 rounded px-2 py-1 text-xs text-white focus:border-dnd-gold outline-none"
                                        value={newTrackerValue}
                                        onChange={(e) => setNewTrackerValue(e.target.value)}
                                    />
                                    <div className="flex gap-2">
                                        <button
                                            onClick={() => {
                                                if (!newTrackerName.trim()) return;
                                                const newTracker = { id: Date.now().toString(), name: newTrackerName, value: newTrackerValue };
                                                setCharacter(prev => ({ ...prev, customTrackers: [...(prev.customTrackers || []), newTracker] }));
                                                setNewTrackerName('');
                                                setNewTrackerValue('');
                                                setShowAddTracker(false);
                                            }}
                                            className="flex-1 bg-dnd-gold text-black text-[10px] font-bold uppercase py-1 rounded"
                                        >
                                            Add
                                        </button>
                                        <button onClick={() => setShowAddTracker(false)} className="flex-1 bg-gray-800 text-gray-400 text-[10px] font-bold uppercase py-1 rounded">Cancel</button>
                                    </div>
                                </div>
                            </div>
                        )}

                        <div className="space-y-2">
                            {character.activeConcentration && (
                                <div className="bg-blue-900/20 border border-blue-500/30 rounded p-2">
                                    <div className="flex justify-between items-start">
                                        <div>
                                            <div className="flex items-center gap-2">
                                                <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse shadow-[0_0_5px_rgba(59,130,246,0.8)]"/>
                                                <div className="font-bold text-blue-100 text-[11px] leading-tight">{character.activeConcentration.name}</div>
                                            </div>
                                            <div className="text-[9px] text-blue-300 italic ml-3.5">{character.activeConcentration.duration || 'Concentration'}</div>
                                        </div>
                                        <button onClick={() => setCharacter(prev => ({ ...prev, activeConcentration: null }))} className="text-gray-400 hover:text-red-400 p-0.5 text-sm leading-none" title="Drop Concentration">&times;</button>
                                    </div>
                                    <div className="flex items-center gap-2 mt-1.5 ml-3.5">
                                        <div className="text-[9px] text-gray-400 font-bold uppercase">Con Save: <span className="text-white">{bonusStr}</span></div>
                                        <button onClick={() => setConcentrationCheck({ dc: 10, spellName: character.activeConcentration!.name })} className="ml-auto px-2 py-0.5 bg-blue-600 hover:bg-blue-500 text-white text-[8px] font-bold uppercase rounded shadow-sm transition-colors">Roll</button>
                                    </div>
                                </div>
                            )}

                            {(character.customTrackers || []).map(tracker => (
                                <div key={tracker.id} className="bg-gray-800/40 border border-gray-700/50 rounded p-2 group/tracker">
                                    <div className="flex justify-between items-center">
                                        <div>
                                            <div className="font-bold text-gray-200 text-[11px] leading-tight">{tracker.name}</div>
                                            {tracker.value && <div className="text-[9px] text-gray-500 italic">{tracker.value}</div>}
                                        </div>
                                        <button
                                            onClick={() => setCharacter(prev => ({ ...prev, customTrackers: (prev.customTrackers || []).filter(t => t.id !== tracker.id) }))}
                                            className="text-gray-600 hover:text-red-400 opacity-0 group-hover/tracker:opacity-100 transition-opacity p-0.5 text-sm leading-none"
                                        >
                                            &times;
                                        </button>
                                    </div>
                                </div>
                            ))}

                            {!character.activeConcentration && (!character.customTrackers || character.customTrackers.length === 0) && !showAddTracker && (
                                <div className="text-[10px] text-gray-600 italic text-center py-2">No active trackers.</div>
                            )}
                        </div>
                    </div>
                );
            case 'features':
                const isDruid = !!character.featureUsage['Wild Shape'];
                return (
                    <div key={widgetKey} className="space-y-4">
                        {isDruid && !character.featureUsage['Wild Shape']?.hidden && (
                             <div className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3 transition-colors`}>
                                 <div className="flex justify-between items-center mb-2"><h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest">Wild Shape</h3><button onClick={() => { setCreatureModalMode('wildshape'); setShowCreatureModal(true); }} disabled={!!character.activeWildShape} className="text-[9px] bg-dnd-gold/10 text-dnd-gold border border-dnd-gold/50 hover:bg-dnd-gold hover:text-black px-2 py-0.5 rounded uppercase font-bold disabled:opacity-50 disabled:cursor-not-allowed">{character.activeWildShape ? 'Active' : 'Transform'}</button></div>
                                 <div className="flex gap-1.5 justify-start">
                                     {Array.from({length: character.featureUsage['Wild Shape']?.max || 2}).map((_, i) => {
                                         const usage = character.featureUsage['Wild Shape']; if (!usage) return null; const usedCount = usage.max - usage.current; const isUsed = i < usedCount;
                                         return (<div key={i} className={`w-4 h-4 cursor-pointer transition-colors border rounded-full ${isUsed ? 'bg-dnd-red border-dnd-red' : 'bg-transparent border-gray-600 hover:border-gray-300'}`} onClick={() => { let used = i + 1; if (usedCount === used) used = i; setCharacter(prev => ({...prev, featureUsage: {...prev.featureUsage, ['Wild Shape']: {...usage, current: usage.max - used}}})); }}></div>);
                                     })}
                                 </div>
                             </div>
                        )}
                        <MagicalCunningWidget character={character} setCharacter={setCharacter} />
                        <DragonWingsWidget character={character} setCharacter={setCharacter} />
                        {(character.classFeatures || []).some((feature: any) => /font of magic/i.test(feature.name || '')) && (
                            <FontOfMagicWidget character={character} setCharacter={setCharacter} />
                        )}
                        {character.featureUsage['Lay on Hands'] && !character.featureUsage['Lay on Hands'].hidden && (
                            <LayOnHandsWidget
                                usage={character.featureUsage['Lay on Hands']}
                                onChange={(value) => setCharacter(prev => ({
                                    ...prev,
                                    featureUsage: {
                                        ...prev.featureUsage,
                                        'Lay on Hands': { ...prev.featureUsage['Lay on Hands'], current: value },
                                    },
                                }))}
                            />
                        )}
                        {Object.entries(character.featureUsage).filter(([name, usage]) => !(/^exalted mutation$/i.test(name) && character.level < 18) && !/^spell-storing item|drain magic item|steel defender: repair|eldritch cannon|experimental elixir|^bloodied but unbowed$|^down but not out$|^dread hand$|^work the crowd$|^heelstomper$|^low blow$|^pocket sand$/i.test(name) && !(/giant stature/i.test(name) && !/dreadnaught/i.test(String(character.armorModel || ''))) && name !== 'Wild Shape' && name !== 'Lay on Hands' && name !== 'Sorcery Points' && name !== 'Dragon Wings' && name !== 'Magical Cunning' && !usage.hidden).map(([name, usage]: [string, any]) => {
                            const usedCount = usage.max - usage.current;
                            const detailTarget = findResourceDetailsTarget(name, usage);
                            return (
                            <div key={name} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3 relative`}>
                                {(() => {
                                    const label = splitResourceLabel(formatResourceName(name, character.level));
                                    return (
                                        <>
                                <div className="flex justify-between items-start gap-2 mb-2">
                                    <div className="min-w-0">
                                        <h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest leading-tight break-words">{label.title}</h3>
                                        {label.subtitle && <p className="text-[9px] text-gray-500 font-bold uppercase tracking-wider leading-tight mt-0.5 break-words">{label.subtitle}</p>}
                                    </div>
                                    <span className="text-[10px] text-gray-500 shrink-0">Reset: {usage.reset === 'short' ? 'Short' : 'Long'}</span>
                                </div>
                                <div className="flex gap-1.5 justify-start pr-7">{Array.from({length: usage.max}).map((_, i) => { const isUsed = i < usedCount; return (<button type="button" key={i} aria-label={`${formatResourceName(name, character.level)} use ${i + 1}`} className={`h-4 w-4 cursor-pointer transition-colors border rounded-full ${isUsed ? 'bg-dnd-red border-dnd-red' : 'bg-transparent border-gray-600 hover:border-dnd-gold hover:bg-dnd-gold/10'}`} onClick={() => { let used = i + 1; if (usedCount === used) used = i; if (name === 'Eldritch Cannon' && used > 0 && !character.activeEldritchCannon) { setShowEldritchCannonModal(true); return; } setCharacter(prev => ({...prev, featureUsage: {...prev.featureUsage, [name]: {...usage, current: usage.max - used}}})); }}></button>); })}</div>
                                {detailTarget && <button type="button" onClick={() => openResourceDetails(name, usage)} className="absolute bottom-2 right-2 text-gray-500 hover:text-dnd-gold text-sm leading-none px-1" title="Open details" aria-label={`Open details for ${formatResourceName(name, character.level)}`}>↗</button>}
                                {name === 'Eldritch Cannon' && !character.activeEldritchCannon && (
                                    <button type="button" onClick={() => setShowEldritchCannonModal(true)} className="mt-2 text-[9px] font-black uppercase tracking-widest text-gray-300 border border-gray-600 bg-gray-800/60 hover:text-white hover:border-gray-500 rounded px-2 py-1 transition-colors">Summon</button>
                                )}
                                        </>
                                    );
                                })()}
                                {name === 'Arrow Crafting' && (
                                    <button
                                        onClick={() => setActiveTab('inventory')}
                                        className="mt-3 text-[9px] text-dnd-gold hover:text-white uppercase font-black tracking-widest flex items-center gap-1.5 transition-colors pt-2 border-t border-gray-800/50 w-full"
                                    >
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="w-3 h-3"><path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/><rect width="20" height="14" x="2" y="6" rx="2"/></svg>
                                        Manage Quiver
                                    </button>
                                )}
                            </div>
                        )})}
                    </div>
                );
            case 'activeCards': {
                const cmClass = getClassWithUiWidget(character, 'activeCards');
                if (!cmClass) return null;
                const cmLevel = cmClass.level;
                const foolStacks = character.foolStacks || 0;

                return (
                    <div key={widgetKey} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3`}>
                        <div className="flex justify-between items-center mb-3">
                            <h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest flex items-center gap-2">
                                Active Cards
                                <button
                                    onClick={() => setShowCardOptionsModal(true)}
                                    className="text-gray-500 hover:text-dnd-gold transition-colors"
                                    title="View Card Reference"
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>
                                </button>
                            </h3>
                            <div className="flex items-center gap-2 flex-wrap justify-end">
                                <span className="text-[9px] text-gray-500 font-bold uppercase">CP {character.featureUsage?.['Choice Points']?.current ?? 0}/{character.featureUsage?.['Choice Points']?.max ?? 0}</span>
                                <button onClick={() => { setDrawMode('random'); setDrawOne(false); setDrawGiveAlly(false); setDrawGuided(false); setGuidedRolls([]); setShowDrawDialog(true); }} className="px-2 py-1 bg-dnd-gold/15 border border-dnd-gold/40 text-dnd-gold text-[9px] font-black uppercase rounded">Pick a Card</button>
                                <button onClick={() => setShowCardOptionsModal(true)} className="px-2 py-1 bg-gray-800 border border-gray-700 text-gray-300 text-[9px] font-black uppercase rounded">Reference</button>
                            </div>
                        </div>

                        <div className="space-y-2">
                            {character.activeCards && character.activeCards.length > 0 ? (
                                character.activeCards.map((card, idx) => (
                                    <div key={`${card.name}-${idx}`} className="bg-gray-800/30 border border-gray-700/50 rounded p-2 flex justify-between items-center">
                                        <div>
                                            <div className="text-xs font-bold text-white">{card.name}</div>
                                            <div className="text-[9px] text-gray-500 uppercase">{card.duration}{card.roundsRemaining !== undefined ? ` · ${card.roundsRemaining} rd` : ''}</div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            {cmLevel >= 7 && (
                                                <button onClick={() => { setCharacter(prev => ({ ...prev, activeCards: (prev.activeCards || []).filter((_: any, i: number) => i !== idx) })); handlePickACard(false, undefined, 1, 1, false, false, true); }} className="text-[9px] bg-gray-800/40 text-gray-400 border border-gray-700 px-1.5 py-0.5 rounded uppercase font-bold">Shuffle</button>
                                            )}
                                            {cmLevel >= 12 && card.roundsRemaining !== undefined && (
                                                <button onClick={() => setCharacter(prev => { const cp = prev.featureUsage?.['Choice Points']; if (!cp || Number(cp.current) < 1) return prev; return { ...prev, featureUsage: { ...prev.featureUsage, 'Choice Points': { ...cp, current: Number(cp.current) - 1 } }, activeCards: (prev.activeCards || []).map((entry: any, i: number) => i === idx ? { ...entry, roundsRemaining: Number(entry.roundsRemaining) + 2 } : entry) }; })} className="text-[9px] bg-purple-900/30 text-purple-300 border border-purple-800 px-1.5 py-0.5 rounded uppercase font-bold">+2 rd</button>
                                            )}
                                            {card.roundsRemaining !== undefined && (
                                                <button onClick={() => setCharacter(prev => ({ ...prev, activeCards: (prev.activeCards || []).map((entry: any, i: number) => i === idx ? { ...entry, roundsRemaining: Math.max(0, Number(entry.roundsRemaining) - 1) } : entry).filter((entry: any) => entry.roundsRemaining === undefined || entry.roundsRemaining > 0) }))} className="text-[9px] bg-gray-800/40 text-gray-400 border border-gray-700 px-1.5 py-0.5 rounded uppercase font-bold">-1 rd</button>
                                            )}
                                            {cmLevel >= 4 && (
                                                <button
                                                    onClick={() => {
                                                        const isWorldActive = character.activeCards?.some(c => c.name === 'The World');
                                                        const stacksToAdd = isWorldActive ? 2 : 1;

                                                        setCharacter(prev => ({
                                                            ...prev,
                                                            activeCards: prev.activeCards?.filter((_, i) => i !== idx),
                                                            foolStacks: (prev.foolStacks || 0) + stacksToAdd
                                                        }));

                                                        if (cmLevel >= 20) {
                                                            handlePickACard(true);
                                                        }
                                                    }}
                                                    className="text-[9px] bg-gray-800/40 text-gray-400 border border-gray-700 hover:bg-gray-700 hover:text-white px-1.5 py-0.5 rounded uppercase font-bold transition-colors"
                                                    title="Sacrifice card for a Fool Stack"
                                                >
                                                    Sacrifice
                                                </button>
                                            )}
                                            <button
                                                onClick={() => setCharacter(prev => ({
                                                    ...prev,
                                                    activeCards: prev.activeCards?.filter((_, i) => i !== idx)
                                                }))}
                                                className="text-gray-500 hover:text-red-400 transition-colors"
                                            >
                                                &times;
                                            </button>
                                        </div>
                                    </div>
                                ))
                            ) : (
                                <div className="text-center py-4 text-gray-600 italic text-[10px]">No cards currently active.</div>
                            )}
                        </div>

                        <div className="mt-2 flex gap-2 flex-wrap">
                            {/destiny caster/i.test(String(cmClass.subclass?.name || '')) && Number(cmClass.level) >= 8 && (character.featureUsage?.['Free Devil']?.current || 0) > 0 && (
                                <button disabled={(character.activeCards || []).some((card: any) => card.name === 'The Devil')} onClick={() => { const existing = (character.activeCards || []).some((card: any) => card.name === 'The Devil'); if (existing) return; setCharacter(prev => ({ ...prev, featureUsage: { ...prev.featureUsage, 'Free Devil': { ...prev.featureUsage['Free Devil'], current: Number(prev.featureUsage['Free Devil'].current) - 1 } } })); handlePickACard(true, 'The Devil'); }} className="px-2 py-1 bg-red-900/30 border border-red-800 rounded text-[8px] font-black uppercase text-red-300 disabled:opacity-30 disabled:cursor-not-allowed">Free Devil ({character.featureUsage['Free Devil'].current}/{character.featureUsage['Free Devil'].max})</button>
                            )}

                        </div>
                        <div className="mt-3 flex gap-2 flex-wrap">
                            <button onClick={() => setCharacter(prev => ({ ...prev, activeCards: (prev.activeCards || []).map((card: any) => card.roundsRemaining !== undefined ? { ...card, roundsRemaining: Number(card.roundsRemaining) - 1 } : card).filter((card: any) => card.roundsRemaining === undefined || card.roundsRemaining > 0) }))} className="px-2 py-1 bg-gray-800 border border-gray-700 rounded text-[8px] font-black uppercase text-gray-300">Next Round</button>
                            <button onClick={() => setCharacter(prev => ({ ...prev, activeCards: (prev.activeCards || []).filter((card: any) => card.duration !== 'Scene') }))} className="px-2 py-1 bg-gray-800 border border-gray-700 rounded text-[8px] font-black uppercase text-gray-300">End Scene</button>
                            <span className="text-[8px] text-gray-500 font-bold uppercase self-center">Medium {(character.activeCards || []).filter((c: any) => c.duration === 'Medium').length}/{/(support cards)/i.test(String((character.classes || []).find((c: any) => c.definition?.index === 'card-master')?.subclass?.name || '')) ? (cmLevel >= 16 ? 5 : 3) : 2} · Long {(character.activeCards || []).filter((c: any) => c.duration === 'Long').length}/{/(support cards)/i.test(String((character.classes || []).find((c: any) => c.definition?.index === 'card-master')?.subclass?.name || '')) ? (cmLevel >= 16 ? 5 : 3) : 2}</span>
                        </div>
                        {cmLevel >= 6 && (
                            <div className="mt-3 pt-2 border-t border-gray-800/50 space-y-1">
                                <div className="flex justify-between text-[9px] font-bold text-gray-500 uppercase"><span>Emergency Reserve</span><span>{character.featureUsage?.['Emergency Reserve']?.current ?? 0}/{character.featureUsage?.['Emergency Reserve']?.max ?? 0}</span></div>
                                <div className="flex gap-1"><select value={reserveChoice} onChange={e => setReserveChoice(e.target.value)} className="flex-1 bg-black/40 border border-gray-700 rounded px-1 text-[8px] text-gray-300"><option value="">Bind a spell…</option>{(character.spells || []).filter((spell: any) => Number(spell.level) > 0 && /shield|mage armor|absorb elements|misty step|dimension door|fly|invisibility|haste|feather fall|blur|mirror image|freedom of movement|greater invisibility|teleport|expeditious retreat|jump|levitate|gaseous form|etherealness|word of recall|plane shift|far step|thunder step/i.test(String(spell.name || ''))).map((spell: any) => <option key={spell.index} value={spell.name}>{spell.name}</option>)}</select><button disabled={!reserveChoice || (character.emergencyReserve || []).length >= 5} onClick={() => { setCharacter(prev => ({ ...prev, emergencyReserve: [...(prev.emergencyReserve || []), { spell: reserveChoice, used: false }] })); setReserveChoice(''); }} className="px-2 py-1 bg-gray-800 border border-gray-700 rounded text-[8px] font-black uppercase text-gray-300 disabled:opacity-30">Bind</button></div>
                                {(character.emergencyReserve || []).map((entry: any, index: number) => <div key={`${entry.spell}-${index}`} className="flex justify-between bg-gray-800/40 rounded px-2 py-0.5"><span className="text-[8px] text-gray-300">{entry.spell}</span><button disabled={entry.used} onClick={() => setCharacter(prev => ({ ...prev, emergencyReserve: (prev.emergencyReserve || []).map((item: any, i: number) => i === index ? { ...item, used: true } : item), featureUsage: { ...prev.featureUsage, 'Emergency Reserve': { ...prev.featureUsage['Emergency Reserve'], current: Math.max(0, Number(prev.featureUsage['Emergency Reserve']?.current || 0) - 1) } } }))} className="text-[8px] font-black uppercase text-dnd-gold disabled:opacity-30">{entry.used ? 'Spent' : 'Cast'}</button></div>)}
                            </div>
                        )}
                        {cmLevel >= 4 && (
                            <div className="mt-4 pt-3 border-t border-gray-800/50">
                                <div className="flex justify-between items-center mb-2">
                                    <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Fool Stacks</span>
                                    <div className="flex items-center gap-2">
                                        <button
                                            onClick={() => setCharacter(prev => ({ ...prev, foolStacks: Math.max(0, (prev.foolStacks || 0) - 1) }))}
                                            className="w-5 h-5 flex items-center justify-center bg-gray-800 border border-gray-700 rounded text-gray-400 hover:text-white"
                                        >
                                            -
                                        </button>
                                        <span className="text-xs font-bold text-purple-400 w-4 text-center">{foolStacks}</span>
                                        <button
                                            onClick={() => setCharacter(prev => ({ ...prev, foolStacks: (prev.foolStacks || 0) + 1 }))}
                                            className="w-5 h-5 flex items-center justify-center bg-gray-800 border border-gray-700 rounded text-gray-400 hover:text-white"
                                        >
                                            +
                                        </button>
                                    </div>
                                </div>
                                <div className="flex gap-2 items-center">
                                    <p className="text-[9px] text-gray-500 italic leading-tight flex-1">
                                        Sacrifice active cards to gain stacks. Expend all stacks to cast the Fool Spell.
                                    </p>
                                    {foolStacks > 0 && (
                                        <button
                                            onClick={() => {
                                                const isWorldActive = character.activeCards?.some(c => c.name === 'The World');
                                                const isLevel20 = cmLevel >= 20;
                                                let diceCount = 4 + foolStacks * Math.max(1, intMod);
                                                if (isWorldActive) diceCount *= 2;

                                                roll(`${diceCount}d12 + ${intMod + prof}`, 'The Fool Spell Damage');
                                                setCharacter(prev => ({ ...prev, foolStacks: 0 }));
                                            }}
                                            className="text-[9px] bg-purple-900/40 text-purple-300 border border-purple-700 hover:bg-purple-700 hover:text-white px-2 py-1 rounded uppercase font-black tracking-widest transition-colors"
                                        >
                                            Cast
                                        </button>
                                    )}
                                </div>
                            </div>
                        )}

                        {character.exhaustion > 0 && (
                            <div className="mt-3 pt-2 border-t border-red-900/30 flex items-center justify-between">
                                <span className="text-[9px] font-bold text-red-500 uppercase">Exhaustion Level</span>
                                <div className="flex items-center gap-2">
                                    <span className="text-xs font-bold text-red-400">{character.exhaustion}</span>
                                    <button
                                        onClick={() => setExhaustion(0)}
                                        className="text-[9px] bg-red-900/20 text-red-400 border border-red-900/40 hover:bg-red-900/40 hover:text-white px-1.5 py-0.5 rounded uppercase font-bold transition-colors"
                                    >
                                        Clear
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                );
            }
            case 'saves':
                const situationalSaves = activeModifiers.filter(m => m.type === 'advantage' && m.target === 'saves' && (m.filter || (m.condition && !/^unless\b/i.test(String(m.condition)))));
                return (
                    <div key={widgetKey} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3`}>
                         <div className="flex justify-between items-center mb-2"><h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest">Saving Throws</h3></div>
                         <div className="space-y-1">{ABILITY_NAMES.map(stat => {
                             const startingSaves = new Set((character.classes[0]?.definition.saving_throws || []).map(s => String(s.index || s.name || '').toLowerCase()));
                             const nonStartingSaves = new Set(character.classes.slice(1).flatMap(c => (c.definition.saving_throws || []).map(s => String(s.index || s.name || '').toLowerCase())));
                             const storedSave = (character.savingThrowProficiencies || []).some(saved => String(saved).toLowerCase() === stat) && !nonStartingSaves.has(stat);
                             const isProf = startingSaves.has(stat) ||
                                            storedSave ||
                                            activeModifiers.some(m => {
                                                if (m.type !== 'proficiency' || m.category !== 'save') return false;
                                                const target = String(m.target || m.value || '').toLowerCase();
                                                return target === stat || target === stat.substring(0, 3) || target === ABILITY_LABELS[stat].toLowerCase();
                                            });

                             const saveBonus = activeModifiers
                                .filter(m => m.type === 'bonus' && (m.target === stat.substring(0,3).toUpperCase() || m.target === 'saves'))
                                .reduce((acc, m) => {
                                    let v = 0;
                                    if (m.value === 'wisMod') v = Math.max(m.min || 1, wisMod);
                                    else if (m.value === 'intMod') v = Math.max(m.min || 1, intMod);
                                    else v = resolveEffectValue(m);
                                    return acc + v;
                                }, 0);

                             const darkAugmentation = (character.classFeatures || []).some((feature: any) => /dark augmentation/i.test(feature.name || '')) && ['str','dex','con'].includes(stat) ? Math.max(1, intMod) : 0;
                             const mod = calculateModifier(getStat(stat)) + (isProf ? prof : 0) + saveBonus + darkAugmentation;
                             const hasFullDisadv = activeModifiers.some(m => m.type === 'disadvantage' && (m.target === `${stat}_save` || (m.target === 'saves' && (!m.filter || m.filter.toLowerCase() === ABILITY_LABELS[stat].toLowerCase()))));
                             const hasFullAdv = activeModifiers.some(m => m.type === 'advantage' && (!m.condition || /^unless\b/i.test(String(m.condition))) && (m.target === `${stat}_save` || (m.target === 'saves' && (!m.filter || m.filter.toLowerCase() === ABILITY_LABELS[stat].toLowerCase()))));

                             return <SavingThrowRow key={stat} label={ABILITY_LABELS[stat]} stat={stat} isProf={isProf} mod={mod} advantage={hasFullAdv} disadvantage={hasFullDisadv} onRoll={roll} onContextMenu={triggerRollMenu} />;
                         })}</div>
                         {(situationalSaves.length > 0 || initAdv) && (() => {
                             const abilityFilters = situationalSaves.map(m => String(m.filter || '')).filter(f => /^(intelligence|wisdom|charisma)$/i.test(f));
                             const labels = [
                                 ...(initAdv ? ['Adv on Initiative'] : []),
                                 ...(abilityFilters.length === situationalSaves.length && abilityFilters.length >= 2
                                     ? [`Adv on ${abilityFilters.map(f => f.slice(0, 3).toUpperCase()).join(', ')} saves`]
                                     : situationalSaves.map(m => `Adv vs ${String(m.filter || m.condition).replace(/^against\s+/i, '')}`)),
                             ];
                             return (
                                 <div className="mt-3 pt-2 border-t border-gray-800/50">
                                     <span className="text-[9px] font-bold text-gray-500 uppercase block mb-1">Situational Advantages</span>
                                     <div className="flex flex-wrap gap-1">
                                         {labels.map((label, i) => (
                                             <span key={i} className="text-[8px] bg-gray-800/60 text-gray-500 px-1.5 py-0.5 rounded border border-gray-700/50">{label}</span>
                                         ))}
                                     </div>
                                 </div>
                             );
                         })()}
                    </div>
                );
            case 'skills':
                const situationalSkills = activeModifiers.filter(m => m.type === 'advantage' && m.target === 'skills' && m.filter);
                return (
                    <div key={widgetKey} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3`}>
                        <h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest mb-2">Skills</h3>
                        <div className="space-y-0.5">
                            {SKILL_LIST.map(skill => {
                                const hasFeatureProf = activeModifiers.some(m => m.type === 'proficiency' && m.target === skill.name && m.category === 'skill');
                                const hasFeatureExpertise = activeModifiers.some(m => m.type === 'expertise' && m.target === skill.name);

                                // Special logic for "Trust the Destiny"
                                const isCardMaster2 = !!getClassWithUiWidget(character, 'activeCards') && (getClassWithUiWidget(character, 'activeCards')?.level || 0) >= 2;
                                const isTrustSkill = isCardMaster2 && (skill.name === 'Arcana' || skill.name === 'Religion');

                                const isProf = character.skills.includes(skill.name) || hasFeatureProf || isTrustSkill;

                                // Expertise if already proficient and has the feature
                                const isExpertise = character.expertise?.includes(skill.name) ||
                                                  hasFeatureExpertise ||
                                                  (isTrustSkill && character.skills.includes(skill.name));

                                const skillBonus = activeModifiers
                                    .filter(m => m.type === 'bonus' && (m.target === skill.name || m.target === 'skills' || m.target === 'ability_checks'))
                                    .reduce((acc, m) => {
                                        let v = 0;
                                        if (m.value === 'wisMod') v = Math.max(m.min || 1, wisMod);
                                        else if (m.value === 'intMod') v = Math.max(m.min || 1, intMod);
                                        else v = Number(m.value) || 0;
                                        return acc + v;
                                    }, 0);

                                const halfProficiency = activeModifiers.some(m =>
                                    m.type === 'half_proficiency'
                                    && (!m.target || ['ability_checks', 'skills', 'skill'].includes(String(m.target).toLowerCase()) || String(m.target).toLowerCase() === skill.name.toLowerCase())
                                );
                                const mod = calculateModifier(getStat(skill.ability))
                                    + (isProf ? prof : 0)
                                    + (isExpertise ? prof : 0)
                                    + (!isProf && !isExpertise && halfProficiency ? Math.floor(prof / 2) : 0)
                                    + skillBonus;
                                const skillKey = skill.name.toLowerCase();
                                const skillSnake = skillKey.replace(/\s+/g, '_');
                                const hasFullAdv = activeModifiers.some(m => {
                                    const target = String(m.target || '').toLowerCase();
                                    if (m.condition && !character.activeConditions?.[String(m.condition).toLowerCase()]) return false;
                                    return m.type === 'advantage' && (
                                        target === skillKey
                                        || target === skillSnake
                                        || (target === 'skills' && (!m.filter || String(m.filter).toLowerCase() === skillKey))
                                    );
                                }) || isTrustSkill;

                                const armorStealthDisadvantage = (character.inventory || []).some(item => item.equipped && item.stealth_disadvantage);
                                return <SkillRow key={skill.name} skill={skill.name} stat={skill.ability} isProf={isProf} isExpertise={isExpertise} mod={mod} advantage={hasFullAdv} disadvantage={skill.name === 'Stealth' && armorStealthDisadvantage} onRoll={roll} onContextMenu={triggerRollMenu} />;
                            })}
                        </div>
                        {situationalSkills.length > 0 && (
                            <div className="mt-3 pt-2 border-t border-gray-800/50">
                                <span className="text-[9px] font-bold text-gray-500 uppercase block mb-1">Situational Advantages</span>
                                <div className="flex flex-wrap gap-1">
                                    {situationalSkills.map((m, i) => (
                                        <span key={i} className="text-[8px] bg-gray-800/60 text-gray-500 px-1.5 py-0.5 rounded border border-gray-700/50">Adv on {m.filter}</span>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                );
            case 'proficiencies':
                const charLanguages = Array.from(new Set([...(character.languages || []), ...(character.race?.languages?.map(l => l.name) || [])]));
                const classProficiencies = character.classes.flatMap((c, index) => getClassProficiencies(c, index === 0).map((p: any) => p.name));
                const toolMap = new Map<string, string>();
                [
                    ...(character.toolProficiencies || []),
                    ...classProficiencies.filter((prof: string) => isToolProficiency(prof)),
                    ...activeModifiers.filter(m => m.type === 'proficiency' && m.category === 'tool').map(m => m.target),
                ].forEach(tool => toolMap.set(String(tool).toLowerCase(), tool));
                const charTools = Array.from(toolMap.values());
                const allProfs = Array.from(new Set([
                    ...classProficiencies.filter((prof: string) => !isToolProficiency(prof)),
                    ...(character.race?.starting_proficiencies?.map(p => p.name).filter((prof: string) => !isToolProficiency(prof)) || []),
                    ...activeModifiers.filter(m => m.type === 'proficiency' && (m.category === 'weapon' || m.category === 'armor')).map(m => m.target)
                ]));
                return (
                    <div key={widgetKey} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3`}>
                        <h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest mb-2">Proficiencies & Languages</h3>
                        <div className="text-xs text-gray-300 space-y-4">
                            <div><span className="font-bold text-gray-500 block mb-1 uppercase text-[10px] tracking-wider">Armor & Weapons</span><div className="flex flex-wrap gap-1">{allProfs.map((p, i) => (<span key={i} className="bg-gray-800/80 px-2 py-0.5 rounded text-gray-300 border border-gray-700/50">{cleanProficiencyName(p)}</span>))}</div></div>
                            {charTools.length > 0 && (<div><span className="font-bold text-gray-500 block mb-1 uppercase text-[10px] tracking-wider">Tools</span><div className="flex flex-wrap gap-1">{charTools.map(t => (<span key={t} className="bg-gray-800/80 px-2 py-0.5 rounded text-gray-300 border border-gray-700/50">{cleanProficiencyName(t)}</span>))}</div></div>)}
                            <div><span className="font-bold text-gray-500 block mb-1 uppercase text-[10px] tracking-wider">Languages</span><div className="flex flex-wrap gap-1">{charLanguages.map(l => <span key={l} className="bg-gray-800/80 px-2 py-0.5 rounded text-gray-300 border border-gray-700/50">{l}</span>)}</div></div>
                        </div>
                    </div>
                );
            case 'spells':
                if (!showSpellsTab) return null;
                const widgetSlots = (Object.entries(character.spellSlots) as [string, {max: number, current: number}][]).map(([l, s]) => ({ level: parseInt(l), ...s })).filter(s => (s.max as number) > 0).sort((a, b) => a.level - b.level);
                return (
                    <div key={widgetKey} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3`}>
                        <div className="flex justify-between items-center mb-2 cursor-pointer hover:text-dnd-gold" onClick={() => setActiveTab('spells')}><h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest">Spells</h3><span className="text-[10px] text-gray-500">View All &rarr;</span></div>
                        <div className="flex justify-between text-xs text-gray-300 mb-2"><span>DC: <strong className="text-white">{spellSave}</strong></span><span>Attack: <strong className="text-white">+{spellAttack}</strong></span></div>
                        <div className="space-y-2 max-h-40 overflow-y-auto custom-scrollbar pr-1">{widgetSlots.map(slot => (<div key={slot.level} className="flex gap-1 items-center"><span className="text-[9px] font-bold text-gray-500 w-4">{slot.level}</span><div className="flex gap-0.5 flex-wrap">{Array.from({length: slot.max}).map((_, i) => { const usedCount = (slot.max as number) - (slot.current as number); const isUsed = i < usedCount; return (<div key={i} className={`w-2.5 h-2.5 rounded-full border ${isUsed ? 'bg-dnd-red border-dnd-red' : 'bg-transparent border-gray-600'}`}></div>); })}</div></div>))}{widgetSlots.length === 0 && <span className="text-gray-500 text-[10px]">No slots.</span>}</div>
                    </div>
                );
            case 'inventory':
                const { cp, sp, ep, gp, pp } = character.currency;
                return (
                    <div key={widgetKey} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3 h-min overflow-hidden flex flex-col`}>
                        <div className="flex justify-between items-center mb-2 cursor-pointer hover:text-dnd-gold" onClick={() => setActiveTab('inventory')}><h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest">Inventory</h3><span className="text-[10px] text-gray-500">View All &rarr;</span></div>

                        {character.encumbranceEnabled !== false && <div className="mb-3 space-y-1"><div className="flex justify-between text-[9px] text-gray-500 font-bold uppercase"><span>Encumbrance</span><span className={Number(currentWeight) > Number(maxWeight) ? 'text-dnd-red' : 'text-gray-400'}>{Number(currentWeight).toFixed(1)} / {maxWeight} lb</span></div><div className="w-full bg-gray-800 h-1.5 rounded-full overflow-hidden"><div className={`h-full ${Number(currentWeight) > Number(maxWeight) ? 'bg-dnd-red' : 'bg-gray-500'}`} style={{width: `${Math.min(100, (Number(currentWeight)/Number(maxWeight))*100)}%`}}></div></div></div>}
                        <div className="grid grid-cols-5 gap-1">{[{ label: 'PP', val: pp }, { label: 'GP', val: gp }, { label: 'EP', val: ep }, { label: 'SP', val: sp }, { label: 'CP', val: cp }].map((c) => (<div key={c.label} className="flex flex-col items-center p-1 rounded bg-gray-800/55 border border-gray-700/70"><span className="text-[8px] font-bold uppercase mb-0.5 text-gray-500">{c.label}</span><span className="text-[10px] font-bold leading-none text-gray-200">{c.val}</span></div>))}</div>
                    </div>
                );
            case 'actions': {
                const topAttacks = getAttacks().filter((att: any) => att.type !== 'Maneuver' && (att.hit !== null || att.save || (att.damage && att.damage !== '-' && att.damage !== 'See Desc'))).slice(0, 3);
                return (
                    <div key={widgetKey} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3`}>
                        <div className="flex justify-between items-center mb-2 cursor-pointer hover:text-dnd-gold" onClick={() => setActiveTab('actions')}>
                            <h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest">Actions</h3>
                            <span className="text-[10px] text-gray-500">View All &rarr;</span>
                        </div>
                        <div className="space-y-1">{topAttacks.map((att, i) => (<div key={i} className="flex justify-between items-center text-xs text-gray-300"><span className="truncate w-24">{att.name}</span><span className="font-bold text-gray-400">{att.save ? `DC ${att.save.dc}` : att.hit !== null && att.hit !== undefined ? formatModifier(att.hit) : '-'}</span></div>))}</div>
                    </div>
                );
            }
            case 'exhaustion':
                return (
                    <div key={widgetKey} className={`${WIDGET_BG} border border-dnd-red/30 rounded-lg p-3`}>
                        <div className="flex justify-between items-center mb-2">
                            <h3 className="font-bold text-xs text-dnd-red uppercase tracking-widest">Exhaustion</h3>
                            {(character.exhaustion || 0) > 0 && (
                                <button
                                    onClick={() => setExhaustion(0)}
                                    className="text-[9px] text-gray-500 hover:text-white uppercase font-bold"
                                >
                                    Clear
                                </button>
                            )}
                        </div>
                        <div className="flex items-center justify-between">
                            <div className="flex gap-1">
                                {[1, 2, 3, 4, 5, 6].map(lvl => (
                                    <button
                                        key={lvl}
                                        onClick={() => setExhaustion(character.exhaustion === lvl ? lvl - 1 : lvl)}
                                        className={`w-5 h-5 rounded-full border flex items-center justify-center text-[10px] font-bold transition-all ${lvl <= (character.exhaustion || 0) ? 'bg-dnd-red border-dnd-red text-white' : 'bg-gray-800 border-gray-600 text-gray-500 hover:border-dnd-red'}`}
                                    >
                                        {lvl}
                                    </button>
                                ))}
                            </div>
                            <span className="text-[10px] font-bold text-gray-400 uppercase">Level {character.exhaustion || 0}</span>
                        </div>
                        {character.exhaustion && character.exhaustion > 0 && (
                            <div className="mt-2 text-[9px] text-gray-400 italic">
                                {character.exhaustion === 1 && "Disadvantage on ability checks"}
                                {character.exhaustion === 2 && "Speed halved"}
                                {character.exhaustion === 3 && "Disadvantage on attack rolls and saving throws"}
                                {character.exhaustion === 4 && "Hit point maximum halved"}
                                {character.exhaustion === 5 && "Speed reduced to 0"}
                                {character.exhaustion === 6 && "Death"}
                            </div>
                        )}
                    </div>
                );
            case 'rules':
                return (<div key={widgetKey} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3`}><div className="flex justify-between items-center mb-2 cursor-pointer hover:text-dnd-gold" onClick={() => setActiveTab('rules')}><h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest">Rules</h3><span className="text-[10px] text-gray-500">View All &rarr;</span></div><div className="grid grid-cols-2 gap-2"><button onClick={() => setActiveTab('rules')} className="bg-gray-800/60 border border-gray-600 rounded p-1 text-[10px] hover:border-dnd-gold">Conditions</button><button onClick={() => setActiveTab('rules')} className="bg-gray-800/60 border border-gray-600 rounded p-1 text-[10px] hover:border-dnd-gold">General</button></div></div>);
            case 'senses':
                const hasSkillProficiency = (skillName: string) => character.skills.includes(skillName)
                    || activeModifiers.some((m: any) => m.type === 'proficiency' && m.category === 'skill' && String(m.target).toLowerCase() === skillName.toLowerCase());
                const passPerc = 10 + calculateModifier(getStat('wis')) + (hasSkillProficiency('Perception') ? prof : 0) + (character.expertise?.includes('Perception') ? prof : 0);
                const passInv = 10 + calculateModifier(getStat('int')) + (hasSkillProficiency('Investigation') ? prof : 0) + (character.expertise?.includes('Investigation') ? prof : 0);
                const passIns = 10 + calculateModifier(getStat('wis')) + (hasSkillProficiency('Insight') ? prof : 0) + (character.expertise?.includes('Insight') ? prof : 0);
                const senseValue = (sense: string) => {
                    const base = activeModifiers
                        .filter((m: any) => (m.type === 'set' || m.type === 'sense') && (m.target === sense || m.stat === sense || m.sense === sense))
                        .reduce((max: number, m: any) => Math.max(max, Number(m.value || 0)), 0);
                    const bonus = activeModifiers
                        .filter((m: any) => (m.type === 'bonus' || m.type === 'stat_bonus') && (m.target === sense || m.stat === sense))
                        .reduce((sum: number, m: any) => sum + Number(m.value || 0), 0);
                    return base + bonus;
                };
                const dv = senseValue('darkvision');
                const blindsight = senseValue('blindsight');
                const tremorsense = senseValue('tremorsense');
                const hasWitchSight = (character.classFeatures || []).some((feature: any) => /witch sight/i.test(feature.name || ''));
                const truesight = Math.max(senseValue('truesight'), hasWitchSight ? 30 : 0);
                return (
                    <div key={widgetKey} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3`}>
                         <h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest mb-2">Senses</h3>
                         <div className="grid grid-cols-2 gap-y-2 text-xs"><div className="flex items-center gap-2"><span className="bg-gray-800 w-6 h-6 flex items-center justify-center rounded font-bold text-white border border-gray-600">{passPerc}</span><span className="text-gray-400">Passive Percep.</span></div><div className="flex items-center gap-2"><span className="bg-gray-800 w-6 h-6 flex items-center justify-center rounded font-bold text-white border border-gray-600">{passIns}</span><span className="text-gray-400">Passive Insight</span></div><div className="flex items-center gap-2"><span className="bg-gray-800 w-6 h-6 flex items-center justify-center rounded font-bold text-white border border-gray-600">{passInv}</span><span className="text-gray-400">Passive Invest.</span></div><div className="col-span-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="flex items-center gap-1"><span className="bg-gray-800 w-6 h-6 flex items-center justify-center rounded text-[10px] font-bold text-white border border-gray-600 italic">DV</span><span className="text-gray-400">Darkvision: {dv > 0 ? `${dv} ft` : 'None'}</span></span>
                        {blindsight > 0 && <span className="text-gray-400">Blindsight: {blindsight} ft</span>}
                        {tremorsense > 0 && <span className="text-gray-400">Tremorsense: {tremorsense} ft</span>}
                        {truesight > 0 && <span className="text-gray-400">Truesight: {truesight} ft</span>}
                    </div></div>
                    </div>
                );
            case 'movement':
                return (
                    <div key={widgetKey} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3 relative`}>
                        <h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest mb-2">Movement</h3>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                            <SquareStatBox
                                label="Walking"
                                subLabel="Speed"
                                value={`${speed} ft.`}
                                tooltip={
                                    <div className="space-y-1">
                                        {speedBreakdown.map((entry, i) => (
                                            <div key={i} className="flex justify-between text-[10px]">
                                                <span className="text-gray-400">{entry.label}</span>
                                                <span className="text-white font-mono">{entry.value}</span>
                                            </div>
                                        ))}
                                        <div className="border-t border-gray-700 mt-1 pt-1 flex justify-between text-[10px] font-bold">
                                            <span className="text-dnd-gold">Total</span>
                                            <span className="text-white">{speed} ft.</span>
                                        </div>
                                    </div>
                                }
                            />
                            {specialSpeeds.map((sp, idx) => (
                                <SquareStatBox
                                    key={idx}
                                    label={sp.type}
                                    subLabel="Speed"
                                    value={`${sp.speed} ft.`}
                                    tooltip={
                                        <div className="text-[10px]">
                                            <span className="text-gray-400">Source: </span>
                                            <span className="text-white font-mono">{sp.source}</span>
                                        </div>
                                    }
                                />
                            ))}
                        </div>
                    </div>
                );
            case 'defenses':
                const hasFiendishResilience = (character.classFeatures || []).some((feature: any) => /fiendish resilience/i.test(feature.name || ''));
                const fiendishDamage = hasFiendishResilience ? String(character.fiendishResilience || '') : '';
                const res = Array.from(new Set(activeModifiers.filter(m => m.type === 'resistance').map(m => String(m.value))));
                const imm = Array.from(new Set(activeModifiers.filter(m => m.type === 'immunity').map(m => String(m.value))));
                const vuln = Array.from(new Set(activeModifiers.filter(m => m.type === 'vulnerability').map(m => String(m.value))));
                const advDef: string[] = [];

                const defensiveFeatureNames = new Set([
                    'Evasion', 'Uncanny Dodge', 'Aura of Protection', 'Danger Sense', 'Deflect Energy',
                ]);
                const defensiveFeatureSources = [
                    ...character.classes.flatMap(c => ((c.definition as any).feature_details || [])
                        .filter((feature: any) => (feature.level || 0) <= c.level)
                        .map((feature: any) => ({ ...feature, source: c.definition.name }))),
                    ...character.classes.flatMap(c => ((c.subclass as any)?.feature_details || [])
                        .filter((feature: any) => (feature.level || 0) <= c.level)
                        .map((feature: any) => ({ ...feature, source: c.subclass?.name }))),
                ];
                const defensiveFeatures: { name: string, desc: string }[] = [];
                defensiveFeatureSources.forEach((feature: any) => {
                    if (!defensiveFeatureNames.has(feature.name)) return;
                    if (defensiveFeatures.some(item => item.name === feature.name)) return;
                    defensiveFeatures.push({
                        name: feature.name,
                        desc: Array.isArray(feature.desc) ? feature.desc.join(' ') : (feature.desc || ''),
                    });
                });

                return (
                    <div key={widgetKey} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3`}>
                        <h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest mb-2">Defenses</h3>
                        <div className="flex flex-wrap gap-1">
                            {res.map(r => (<span key={`res-${r}`} className="bg-blue-900/30 border border-blue-800/50 px-1.5 py-0.5 rounded text-[9px] text-blue-200 font-bold uppercase">Resist: {r}</span>))}
                            {imm.map(i => (<span key={`imm-${i}`} className="bg-purple-900/30 border border-purple-800/50 px-1.5 py-0.5 rounded text-[9px] text-purple-200 font-bold uppercase">Immune: {i}</span>))}
                            {vuln.map(v => (<span key={`vuln-${v}`} className="bg-red-900/30 border border-red-800/50 px-1.5 py-0.5 rounded text-[9px] text-red-200 font-bold uppercase">Vulnerable: {v}</span>))}
                            {hasFiendishResilience && (
                                <label className="flex items-center gap-1.5 text-[9px] text-gray-500 font-bold uppercase tracking-wide">
                                    Fiendish Resilience
                                    <span className="relative inline-flex items-center">
                                        <select value={fiendishDamage} onChange={e => setCharacter(prev => ({ ...prev, fiendishResilience: e.target.value }))} className={`appearance-none border rounded h-6 pl-2 pr-5 text-[9px] uppercase outline-none ${fiendishDamage ? 'bg-blue-900/30 border-blue-800/50 text-blue-200 font-bold' : 'bg-black/40 border-gray-700/60 text-gray-400 font-normal'}`} aria-label="Fiendish Resilience damage type">
                                            <option value="">Resist…</option>
                                            {['Acid','Cold','Fire','Lightning','Necrotic','Poison','Psychic','Radiant','Thunder'].map(type => <option key={type} value={type}>Resist: {type}</option>)}
                                        </select>
                                        <ChevronDown size={10} className={`pointer-events-none absolute right-1 ${fiendishDamage ? 'text-blue-300/70' : 'text-gray-500'}`} />
                                    </span>
                                </label>
                            )}
                            {advDef.map(a => (<span key={`adv-${a}`} className="bg-green-900/30 border border-green-800/50 px-1.5 py-0.5 rounded text-[9px] text-green-200 font-bold uppercase">Adv vs {a}</span>))}
                            {defensiveFeatures.map(f => (
                                <div key={f.name} className="group/def relative">
                                    <span className="bg-orange-900/30 border border-orange-800/50 px-1.5 py-0.5 rounded text-[9px] text-orange-200 font-bold uppercase cursor-help">{f.name}</span>
                                    <div className="absolute bottom-full left-0 mb-2 w-64 p-2 bg-gray-900 border border-gray-700 rounded shadow-xl opacity-0 group-hover/def:opacity-100 transition-opacity pointer-events-none z-50 text-[10px] normal-case text-gray-200">
                                        <div className="font-bold text-dnd-gold mb-1 uppercase tracking-wider">{f.name}</div>
                                        {f.desc}
                                    </div>
                                </div>
                            ))}
                            {res.length === 0 && imm.length === 0 && vuln.length === 0 && advDef.length === 0 && defensiveFeatures.length === 0 && !hasFiendishResilience && <span className="text-gray-600 text-xs italic">No special defenses.</span>}
                        </div>
                    </div>
                );
            case 'conditions':
                const sortedConditions = [...STANDARD_CONDITIONS].sort((a, b) => {
                    const aActive = activeConditions.includes(a) || (a === 'Exhaustion' && (character.exhaustion || 0) > 0);
                    const bActive = activeConditions.includes(b) || (b === 'Exhaustion' && (character.exhaustion || 0) > 0);
                    return (bActive ? 1 : 0) - (aActive ? 1 : 0);
                });
                return (
                    <div key={widgetKey} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3`}>
                        <h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest mb-2">Condition Tracker</h3>
                        <div className="flex flex-wrap gap-1">
                            {sortedConditions.map(c => {
                                const isActive = activeConditions.includes(c) || (c === 'Exhaustion' && (character.exhaustion || 0) > 0);
                                return (
                                    <button
                                        key={c}
                                        onClick={() => {
                                            if (c === 'Exhaustion' && (character.exhaustion || 0) > 0) {
                                                // If exhaustion is from cards, maybe we shouldn't allow toggling it here?
                                                // Or we toggle the manual condition.
                                            }
                                            setActiveConditions(prev => prev.includes(c) ? prev.filter(x => x !== c) : [...prev, c]);
                                        }}
                                        className={`px-2 py-1 rounded text-[9px] uppercase font-bold border transition-colors ${isActive ? 'bg-dnd-red border-dnd-red text-white' : 'bg-[#0b0c0e] border-gray-800 text-gray-700 hover:text-gray-500'}`}
                                    >
                                        {c}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                );
            case 'hitDice':
                const dieGroups: Record<string, { max: number, spent: number }> = {};
                character.classes.forEach(c => { const size = String(c.definition.hit_die); if (!dieGroups[size]) dieGroups[size] = { max: 0, spent: 0 }; dieGroups[size].max += c.level; dieGroups[size].spent = character.hitDiceUsage[size] || 0; });
                return (
                    <div key={widgetKey} className={`${WIDGET_BG} border border-[#3e4149]/50 rounded-lg p-3`}>
                        <h3 className="font-bold text-xs text-dnd-gold uppercase tracking-widest mb-2">Hit Dice</h3>
                        <div className="space-y-3">{Object.entries(dieGroups).sort((a, b) => parseInt(b[0]) - parseInt(a[0])).map(([size, usage]) => (<div key={size} className="space-y-1"><div className="flex justify-between text-[10px] font-bold uppercase text-gray-500"><span>d{size}</span><span>{usage.max - usage.spent} / {usage.max} remaining</span></div><div className="flex flex-wrap gap-1">{Array.from({ length: usage.max }).map((_, i) => (<div key={i} onClick={() => { const newSpent = i < usage.spent ? i : i + 1; setCharacter(prev => ({...prev, hitDiceUsage: { ...prev.hitDiceUsage, [size]: newSpent }})); }} className={`w-3 h-3 rounded-full border cursor-pointer transition-all ${i < usage.spent ? 'bg-[#0b0c0e] border-gray-800' : 'bg-dnd-red/20 border-dnd-red/50 hover:border-dnd-red'}`}/>))}</div></div>))}</div>
                    </div>
                );
            default: return null;
        }
    };

    const getAttacks = () => {
        const attacks: any[] = [];
        const featureNamesLower = (character.classFeatures || []).map((feature: any) => String(feature.name || '').toLowerCase());
        const overrides = character.combatOverrides || { hitBonus: 0, damageBonus: 0, hitOverride: null, damageOverride: null };

        // Helper to apply overrides
        const applyOverrides = (baseHit: number | null, baseDamage: string) => {
            let finalHit = baseHit;
            let finalDamage = baseDamage;

            if (finalHit !== null) {
                if (overrides.hitOverride !== null && overrides.hitOverride !== undefined) {
                    finalHit = overrides.hitOverride;
                } else {
                    finalHit += (overrides.hitBonus || 0);
                }
            }

            if (overrides.damageOverride !== null && overrides.damageOverride !== undefined) {
                const diceMatch = baseDamage.match(/^(\d+d\d+)/);
                if (diceMatch) {
                    finalDamage = `${diceMatch[1]}${formatModifier(overrides.damageOverride)}`;
                } else {
                    finalDamage = formatModifier(overrides.damageOverride);
                }
            } else if (overrides.damageBonus && overrides.damageBonus !== 0) {
                const modMatch = baseDamage.match(/([+-]\d+)$/);
                if (modMatch) {
                    const currentMod = parseInt(modMatch[1]);
                    const newMod = currentMod + overrides.damageBonus;
                    finalDamage = baseDamage.replace(/[+-]\d+$/, formatModifier(newMod));
                } else {
                    finalDamage = `${baseDamage}${formatModifier(overrides.damageBonus)}`;
                }
            }

            return { hit: finalHit, damage: finalDamage };
        };

        const monk = character.classes.find(c => ((c.definition as any).level_table || []).some((row: any) => row?.class_specific?.martial_arts || row?.class_specific?.fisticuffs));
        let unarmedDie = '1';
        let unarmedDieVal = 1;
        let unarmedDmgType = 'Bludgeoning';
        let unarmedHitMod = strMod;
        let unarmedDmgMod = strMod;
        let unarmedHitBonus = 0;
        let unarmedDmgBonus = 0;
        let extraUnarmedParts: string[] = [];
        let customUnarmedName = 'Unarmed Strike';

        if (monk) {
            const monkRow = (monk.definition as any).level_table?.find((row: any) => row.level === monk.level);
            const martialDie = monkRow?.class_specific?.martial_arts || monkRow?.class_specific?.fisticuffs;
            if (martialDie) {
                unarmedDie = String(martialDie);
                unarmedDieVal = parseInt(String(martialDie).replace(/^1?d/, ''), 10) || 1;
            }

            if (dexMod > strMod) {
                unarmedHitMod = dexMod;
                unarmedDmgMod = dexMod;
            }
        }

        // Process activeModifiers for unarmed_strike / natural_weapon or stat_bonus
        activeModifiers.forEach((m: any) => {
            const type = m.type;
            const target = (m.target || m.stat || '').toLowerCase();

            if (checkModifierRule(m, { isUnarmed: true, isMeleeWeapon: true, isMelee: true })) {
                if (type === 'unarmed_strike' || type === 'natural_weapon' || target === 'unarmed_strike' || target === 'natural_weapon') {
                    const dieStr = m.die || m.damage_die || m.value;
                    if (typeof dieStr === 'string') {
                        const match = dieStr.match(/(\d*d\d+)/i);
                        if (match) {
                            const dieNumMatch = dieStr.match(/d(\d+)/i);
                            const dieSize = dieNumMatch ? parseInt(dieNumMatch[1]) : 4;
                            if (dieSize > unarmedDieVal || unarmedDie === '1') {
                                unarmedDie = match[1];
                                unarmedDieVal = dieSize;
                            }
                        }
                    }

                    if (m.damage_type) {
                        unarmedDmgType = m.damage_type;
                    }

                    if (m.ability || m.stat) {
                        const ab = (m.ability || m.stat).toLowerCase().substring(0, 3);
                        if (ab === 'highest') {
                            const bestMod = Math.max(strMod, dexMod);
                            unarmedHitMod = bestMod;
                            unarmedDmgMod = bestMod;
                        } else if (['str', 'dex', 'con', 'int', 'wis', 'cha'].includes(ab)) {
                            const modVal = calculateModifier(getStat(ab));
                            unarmedHitMod = modVal;
                            unarmedDmgMod = modVal;
                        }
                    }

                    if (m.name && m.name !== 'Stat Bonus' && m.name !== 'Unarmed Strike') {
                        customUnarmedName = `Unarmed Strike (${m.name})`;
                    }
                }

                if (type === 'stat_bonus' || type === 'bonus') {
                    if (target === 'unarmed_attack' || target === 'melee_attack' || target === 'attack') {
                        unarmedHitBonus += Number(m.value) || 0;
                    } else if (target === 'unarmed_damage' || target === 'melee_damage' || target === 'damage' || target === 'bonus_damage') {
                        const parsed = parseDamageBonus(m.value !== undefined ? m.value : (m.bonus !== undefined ? m.bonus : m.die));
                        unarmedDmgBonus += parsed.flat;
                        extraUnarmedParts.push(...parsed.dice);
                    }
                }
            }
        });

        // Trait/Feature description text fallback
        const raceObj = character.race as any;
        const subraceObj = character.subrace as any;
        const allTraits = [
            ...(raceObj?.traits || []),
            ...(subraceObj?.traits || []),
            ...character.classFeatures.filter((feature: any) => !/^Experimental Elixir/i.test(String(feature.name || '')) && !/Hybrid|Predatory Strikes/i.test(String(feature.name || ''))),
            ...(character.feats || [])
        ];
        allTraits.forEach((t: any) => {
            if ((t.effects || []).some((effect: any) => effect.type === 'attack_rider') && !/(unarmed|claw|jaws|talon)/i.test(String(t.name || ''))) return;
            const rawText = getTextString(t.desc) || getTextString(t.description) || getTextString(t.name);
            const text = rawText.toLowerCase();
            if (text.includes('unarmed strike') || text.includes('unarmed strikes') || text.includes('cat\'s claws') || text.includes('natural weapon') || text.includes('hungry jaws') || text.includes('talons')) {
                if (text.includes('1d4') && unarmedDieVal < 4) { unarmedDie = '1d4'; unarmedDieVal = 4; }
                else if (text.includes('1d6') && unarmedDieVal < 6) { unarmedDie = '1d6'; unarmedDieVal = 6; }
                else if (text.includes('1d8') && unarmedDieVal < 8) { unarmedDie = '1d8'; unarmedDieVal = 8; }

                if (text.includes('slashing')) unarmedDmgType = 'Slashing';
                else if (text.includes('piercing')) unarmedDmgType = 'Piercing';
                else if (text.includes('bludgeoning')) unarmedDmgType = 'Bludgeoning';

                if (t.name && (text.includes('cat\'s claws') || text.includes('hungry jaws') || text.includes('talons'))) {
                    customUnarmedName = `Unarmed Strike (${t.name})`;
                }
            }
        });

        let baseUnarmedDmgStr = '';
        const totalDmgMod = unarmedDmgMod + unarmedDmgBonus;
        if (unarmedDie === '1') {
            if (extraUnarmedParts.length > 0) {
                baseUnarmedDmgStr = combineDamageParts('', totalDmgMod, extraUnarmedParts);
            } else {
                baseUnarmedDmgStr = `${1 + totalDmgMod}`;
            }
        } else {
            baseUnarmedDmgStr = combineDamageParts(unarmedDie, totalDmgMod, extraUnarmedParts);
        }

        const { hit: unarmedHit, damage: unarmedDmg } = applyOverrides(prof + unarmedHitMod + unarmedHitBonus, baseUnarmedDmgStr);

        const getAttackModifiers = (attack: any) => {
            const modifiers: { name: string, desc: string }[] = [];
            const isMelee = attack.range === '5 ft.' || attack.range === '10 ft.';
            const isRanged = !isMelee && attack.range !== 'Self';
            const isWeapon = attack.source && (attack.source.equipment_category?.index === 'weapon' || attack.source.weapon_category);
            const isUnarmed = attack.name === 'Unarmed Strike';
            const isFinesse = attack.notes?.includes('Finesse');
            const isSpell = attack.source && (attack.source.school || attack.type === 'spell');
            const spellName = isSpell ? attack.name : '';

            const source = attack.source;
            const isMonkWeapon = attack.notes?.includes('Monk Weapon') || attack.notes?.includes('Kensei Weapon');
            const isMagic = Boolean(source?.is_magic || source?.requires_attunement || (source?.modifiers && source.modifiers.length > 0) || source?.isInfusion || source?.isPactWeapon || (isMonkWeapon && activeModifiers.some((m: any) => m.type === 'attack_rider' && m.name === 'Empowered Strikes')));
            if (isMagic && isWeapon && !isSpell) {
                modifiers.push({ name: 'Magical Attack', desc: 'This is a magical weapon.' });
            }

            if (isSpell) {
                const spellType = String((attack.source as any)?.damage?.damage_type?.name || '').toLowerCase();
                activeModifiers
                    .filter((m: any) => m.type === 'ignore_resistance' && String(m.damage_type || '').toLowerCase() === spellType)
                    .forEach((m: any) => {
                        if (modifiers.some((modifier: any) => modifier.name === 'Elemental Adept')) return;
                        modifiers.push({ name: 'Elemental Adept', desc: `Your ${m.damage_type} spells ignore Resistance, and 1s on ${m.damage_type} damage dice count as 2s.` });
                    });
            }

            // Weapon-local conditional riders (for example Holy Avenger's
            // extra Radiant damage against Fiends and Undead).
            if (isWeapon && source?.effects) {
                source.effects
                    .filter((effect: any) => effect?.type === 'attack_rider' && (effect.scope === 'this_weapon' || effect.vs))
                    .forEach((effect: any) => {
                        if (modifiers.some((modifier: any) => modifier.name === (effect.name || 'Attack Rider'))) return;
                        modifiers.push({
                            name: effect.name || 'Attack Rider',
                            desc: `${effect.damage ? `Adds ${effect.damage} ` : ''}${effect.damage_type || ''} damage${effect.vs ? ` vs ${effect.vs}` : ''}.`.replace('  ', ' ').trim(),
                        });
                    });
            }

            // Attack riders come from feature data (Sneak Attack, Divine Smite,
            // Radiant Strikes, Brutal Strike, Foe Slayer, Empowered Strikes, ...).
            const riderMatches = (condition: string) => {
                const value = String(condition || '').toLowerCase();
                if (!value) return true;
                if (value.startsWith('spell:')) {
                    return !!isSpell && spellName.toLowerCase() === value.slice('spell:'.length).trim();
                }
                if (value === 'finesse_or_ranged_weapon') return !!isWeapon && (!!isFinesse || !!isRanged);
                if (value.includes('melee') && !isMelee) return false;
                if (value.includes('weapon') && !isWeapon) return false;
                if (value.includes('unarmed') && !isUnarmed) return false;
                if (value.includes('ranged') && !isRanged) return false;
                if (value.includes('finesse') && !isFinesse) return false;
                return true;
            };

            const classTableValue = (key: string): string | number | undefined => {
                for (const characterClass of character.classes) {
                    const row = (characterClass.definition as any).level_table?.find((item: any) => item.level === characterClass.level);
                    const value = row?.class_specific?.[key];
                    if (value !== undefined && value !== null) return value;
                }
                return undefined;
            };

            if (source?.isPactWeapon && activeModifiers.some((m: any) => /lifedrinker/i.test(String(m.name || ''))) && !modifiers.some((modifier: any) => /lifedrinker/i.test(modifier.name))) {
                modifiers.push({ name: 'Lifedrinker', desc: 'Once per turn when you hit with your pact weapon, add 1d6 Necrotic, Psychic, or Radiant damage (your choice).' });
            }
            activeModifiers.filter((m: any) => m.type === 'attack_rider').forEach((m: any) => {
                if (/lifedrinker/i.test(String(m.name || '')) && !source?.isPactWeapon) return;
                const invocationCantrip = /^(agonizing blast|repelling blast)$/i.test(String(m.name || ''))
                    ? character.invocationCantrips?.[m.name]
                    : undefined;
                const riderCondition = invocationCantrip && /^spell:/i.test(String(m.condition || ''))
                    ? `spell:${invocationCantrip}`
                    : m.condition;
                if (!riderMatches(riderCondition)) return;
                let damage = m.damage;
                if (m.scaling?.type === 'class_table' && m.scaling.key) {
                    damage = classTableValue(m.scaling.key) || damage;
                }
                const description = m.description || m.desc
                    || (damage ? `${m.name || 'Attack Rider'} adds ${damage} extra damage.` : '');
                if (modifiers.some((modifier: any) => modifier.name === (m.name || 'Attack Rider'))) return;
                modifiers.push({ name: m.name || 'Attack Rider', desc: description });
            });

            // Special Weapon Modifiers
            if (attack.notes?.includes('Shillelagh')) {
                modifiers.push({ name: 'Shillelagh', desc: 'The weapon becomes magical, its damage die becomes 1d8, and you use your spellcasting ability for attack and damage rolls.' });
            }
            if (attack.notes?.includes('Battle Ready')) {
                modifiers.push({ name: 'Battle Ready', desc: 'When you attack with a magic weapon, you can use your Intelligence modifier, instead of Strength or Dexterity, for the attack and damage rolls.' });
            }
            if (attack.notes?.includes('Pact Weapon')) {
                modifiers.push({ name: 'Pact Weapon', desc: 'You can use your Charisma modifier for attack and damage rolls, and the weapon counts as a Spellcasting Focus.' });
            }
            if (attack.notes?.includes('Hex Weapon')) {
                modifiers.push({ name: 'Hex Warrior', desc: 'You can use your Charisma modifier instead of Strength or Dexterity for attack and damage rolls with this weapon.' });
            }

            return modifiers;
        };

        // Calculate Attack Count (Extra / Additional Attacks). The data-driven
        // extra_attack effects on class/subclass features set the base.
        let attackCount = 1;

        let additionalAttackBonus = 0;
        let maxSetAttacks = attackCount;
        let pactAttackCount = 1;

        activeModifiers.forEach((m: any) => {
            const type = m.type;
            const target = (m.stat || m.target || '').toLowerCase();

            if (
                type === 'extra_attack' ||
                type === 'additional_attack' ||
                target === 'extra_attack' ||
                target === 'additional_attack' ||
                target === 'extra_attacks' ||
                target === 'additional_attacks' ||
                target === 'attacks_per_action' ||
                target === 'attack_count'
            ) {
                if (checkModifierRule(m)) {
                    const val = Number(m.value !== undefined ? m.value : (m.count !== undefined ? m.count : 1));
                    if (/thirsting blade|devouring blade/i.test(String(m.name || ''))) {
                        if (m.mode === 'set' || m.mode === 'override') pactAttackCount = Math.max(pactAttackCount, val);
                        else pactAttackCount += (val > 0 ? val : 1);
                        return;
                    }
                    if (m.mode === 'set' || m.mode === 'override') {
                        maxSetAttacks = Math.max(maxSetAttacks, val);
                    } else {
                        additionalAttackBonus += (val > 0 ? val : 1);
                    }
                }
            }
        });

        attackCount = Math.max(attackCount, maxSetAttacks) + additionalAttackBonus;

        const pugilistHaymaker = String((character.classes || []).find((cls: any) => cls.definition?.index === 'pugilist')?.definition?.index || '') === 'pugilist' && character.activeConditions?.haymaker;
        const unarmedAttack = {
            id: 'action-unarmed',
            name: customUnarmedName,
            range: '5 ft.',
            hit: unarmedHit,
            damage: pugilistHaymaker ? String(unarmedDieVal + totalDmgMod) : unarmedDmg,
            type: unarmedDmgType,
            attackCount,
            notes: pugilistHaymaker ? ['Haymaker: disadvantage, maximum damage'] : [],
            source: { name: customUnarmedName, desc: 'A punch, kick, head-butt, or similar forceful blow.' }
        };
        (unarmedAttack as any).modifiers = getAttackModifiers(unarmedAttack);
        if (customUnarmedName !== 'Unarmed Strike') {
            const baseUnarmed = { ...unarmedAttack, name: 'Unarmed Strike', hit: prof + strMod, damage: `${Math.max(1, 1 + strMod)}`, type: 'Bludgeoning', notes: [], source: { name: 'Unarmed Strike', desc: 'A punch, kick, head-butt, or similar forceful blow.' } };
            (baseUnarmed as any).modifiers = getAttackModifiers(baseUnarmed);
            attacks.push(baseUnarmed);
        }
        attacks.push(unarmedAttack);
        if (character.hybridForm && /lycan/i.test(String((character.classes || []).find((cls: any) => cls.definition?.index === 'blood-hunter')?.subclass?.name || ''))) {
            const hybridLevel = Number((character.classes || []).find((cls: any) => cls.definition?.index === 'blood-hunter')?.level || 0);
            const predatoryDie = hybridLevel >= 11 ? '1d8' : '1d6';
            const predatoryHit = prof + Math.max(strMod, dexMod) + (hybridLevel >= 18 ? 3 : hybridLevel >= 11 ? 2 : hybridLevel >= 7 ? 1 : 0);
            attacks.push({
                id: 'predatory-strikes', name: 'Predatory Strikes', range: '5 ft.', hit: predatoryHit,
                damage: `${predatoryDie}${formatModifier(Math.max(strMod, dexMod) + (hybridLevel >= 18 ? 3 : hybridLevel >= 11 ? 2 : 1))}`, type: 'Slashing',
                notes: ['Hybrid Form: bonus-action extra strike.', ...(character.activeRite && character.activeRite.weaponId === 'unarmed' ? [`Rite: +${character.activeRite.die} ${character.activeRite.damageType}`] : [])],
                source: { name: 'Predatory Strikes', activationType: 'action', desc: ['Hybrid form unarmed strikes.'] },
            });
            attacks.push({
                id: 'predatory-strikes-bonus', name: 'Predatory Strikes (Bonus Action)', range: '5 ft.', hit: predatoryHit,
                damage: `${predatoryDie}${formatModifier(Math.max(strMod, dexMod) + (hybridLevel >= 18 ? 3 : hybridLevel >= 11 ? 2 : 1))}`, type: 'Slashing',
                notes: ['Hybrid Form extra unarmed strike.'], source: { name: 'Predatory Strikes', activationType: 'bonus_action', desc: ['Bonus-action hybrid strike.'] },
            });
        }
        const armorModel = String(character.armorModel || '').toLowerCase();
        const armorModelFeature = featureNamesLower.includes('armor model');
        if (armorModelFeature && ['dreadnaught','guardian','infiltrator'].includes(armorModel)) {
            const modelAttack = armorModel === 'dreadnaught'
                ? { name: 'Force Demolisher', range: '10 ft.', damage: `${character.level >= 15 ? '2d6' : '1d10'} + ${intMod}`, type: 'Force' }
                : armorModel === 'guardian'
                    ? { name: 'Thunder Pulse', range: '5 ft.', damage: `${character.level >= 15 ? '1d10' : '1d8'} + ${intMod}`, type: 'Thunder' }
                    : { name: 'Lightning Launcher', range: '90 ft.', damage: `${character.level >= 15 ? '2d6' : '1d6'} + ${intMod}`, type: 'Lightning' };
            attacks.push({
                id: `armorer-${armorModel}`,
                name: modelAttack.name,
                range: modelAttack.range,
                hit: prof + intMod,
                damage: modelAttack.damage,
                attackCount: (character.classFeatures || []).some((feature: any) => /extra attack/i.test(feature.name || '')) ? 2 : 1,
                type: modelAttack.type,
                notes: [`Armor Model (${character.armorModel}); uses INT.`],
                source: { name: 'Armor Model', activationType: 'action', desc: ['Armorer model weapon.'] },
            });
        }
        if (armorModelFeature && armorModel === 'guardian') {
            attacks.push({
                id: 'armorer-defensive-field', name: 'Defensive Field', range: 'Self', hit: null,
                damage: `${character.level}`, type: 'Temp HP', notes: ['Bonus action: gain temporary HP equal to your Artificer level.'],
                source: { name: 'Defensive Field', activationType: 'bonus_action', desc: ['Gain temporary HP equal to your Artificer level.'] },
            });
        }
        const hasRadiantStrikes = (character.classFeatures || []).some((feature: any) => /radiant strikes/i.test(feature.name || ''));
        if (hasRadiantStrikes) {
            attacks.push({
                id: 'radiant-strikes',
                name: 'Radiant Strikes (once per hit)',
                range: '5 ft.',
                hit: null,
                damage: '1d8',
                type: 'Radiant',
                notes: ['Add to a Melee weapon or Unarmed Strike hit.'],
                source: { name: 'Radiant Strikes', activationType: 'action', desc: ['Extra 1d8 Radiant damage on a hit.'] },
            });
        }

        // --- Card Master: The Fool Spell ---
        const cmClass = getClassWithUiWidget(character, 'activeCards');
        if (cmClass && cmClass.level >= 4 && (character.foolStacks || 0) > 0) {
            const foolStacks = character.foolStacks || 0;
            const isWorldActive = character.activeCards?.some(c => c.name === 'The World');
            const isLevel20 = cmClass.level >= 20;
            const isPowerfool = /destiny caster/i.test(String(cmClass.subclass?.name || '')) && cmClass.level >= 12;

            let diceCount = 4 + foolStacks * Math.max(1, calculateModifier(getStat('cha')));
            if (isWorldActive) diceCount *= 2;
            const foolMod = calculateModifier(getStat('cha')) + prof;
            const damageDice = isPowerfool ? `${diceCount * 12 + foolMod}` : `${diceCount}d12 + ${foolMod}`;
            const { hit: foolHit, damage: foolDmg } = applyOverrides(null, damageDice);
            attacks.push({
                id: 'action-fool-spell',
                name: 'The Fool Spell',
                range: '60 ft radius',
                hit: foolHit,
                save: null,
                damage: foolDmg,
                type: 'Necrotic',
                notes: [`Consumes all ${foolStacks} Fool Stacks on use.`],
                source: {
                    name: 'The Fool Spell',
                    desc: [
                        `As an action, you expend all ${foolStacks} Fool Stacks to cast this spell.`,
                        `The spell deals ${damageDice} necrotic damage in a 60-foot radius. No saving throw.`
                    ],
                    level: 0,
                    school: { index: 'necromancy', name: 'Necromancy' },
                    casting_time: '1 Action',
                    range: '20 ft radius',
                    components: ['V', 'S'],
                    duration: 'Instantaneous'
                }
            });
        }

        // --- Eldritch Blast ---
        // Removed manual block to handle in spell loop below

        // --- Arrowsmith Specific Arrows ---
        const arrowsmithCls = character.classes.find(c => (c.definition as any).options?.arrowCrafting);
        if (arrowsmithCls) {
            const lvl = arrowsmithCls.level;
            const asDC = 8 + prof + intMod;
            const bow = character.inventory.find(i => i.equipped && (i.name.toLowerCase().includes('bow') || i.name.toLowerCase().includes('crossbow')));
            const rangeStr = typeof bow?.range === 'string' ? bow.range : bow?.range ? `${bow.range.normal}${bow.range.long ? `/${bow.range.long}` : ''} ft.` : '80/320 ft.';

            // Made to Kill Bonus: +1 at 10, +2 at 15, +3 at 20
            const mtkBonus = lvl >= 20 ? 3 : lvl >= 15 ? 2 : lvl >= 10 ? 1 : 0;
            // Trained Archer Bonus (Lvl 17): Add Int to hit/dmg
            const taBonus = lvl >= 17 ? intMod : 0;

            const featureText = (character.classFeatures || []).map((feature: any) => `${feature.name || ''} ${(feature.desc || []).join?.(' ') || ''}`).join(' | ');
            const archery = /archery/i.test(featureText) ? 2 : 0;
            const closeQuarters = /close quarters shooter/i.test(featureText) ? 1 : 0;
            const bowHit = prof + dexMod + archery + closeQuarters + mtkBonus + taBonus;
            const bowDmg = bow?.damage?.damage_dice || '1d8';
            const bracers = (character.inventory || []).some((item: any) => item.equipped && /bracers of archery/i.test(String(item.name || ''))) ? 2 : 0;
            const baseDmgBonus = dexMod + mtkBonus + taBonus + bracers;
            const finalBowDmg = `${bowDmg}${formatModifier(baseDmgBonus)}`;

            // Arrowsmith definitions come from the class document.
            const allArrowDefinitions = (arrowsmithCls.definition as any).options?.arrows || [];

            // Only show arrows that are actually in the inventory (quantity > 0)
            const arrowInventory = bow ? character.inventory.filter(i => i.id.startsWith('as-arrow-') && i.quantity > 0) : [];

            arrowInventory.forEach(invItem => {
                // Extract base name from ID as-arrow-silent -> silent
                const arrowBaseName = invItem.id.replace('as-arrow-', '').replace(/-/g, ' ');
                const def = allArrowDefinitions.find(d => d.name.toLowerCase() === arrowBaseName);

                if (def && def.level <= lvl) {
                    const desc = String(def.desc || '').replace(/\{dc\}/g, String(asDC));
                    let damageFormula = def.calc === 'halfBow'
                        ? `(${bowDmg}/2)${formatModifier(Math.floor(baseDmgBonus / 2))}`
                        : def.dmg
                            ? `${def.dmg}${def.addBaseDamage ? formatModifier(baseDmgBonus) : ''}`
                            : def.dmgPlus
                                ? `${bowDmg}${def.dmgPlus}${formatModifier(baseDmgBonus)}`
                                : finalBowDmg;
                    const arrowSpec = String(arrowsmithCls.subclass?.name || '');
                    const extraNotes: string[] = ['Arrowsmith', `Qty: ${invItem.quantity}`];
                    if (/toxins/i.test(arrowSpec)) {
                        if (Number(lvl) >= 8) { damageFormula += ' + 1d10 Poison'; extraNotes.push('Sickly Arrows: +1d10 poison'); }
                        if (Number(lvl) >= 11) { damageFormula += ' + 1d10 Cold'; extraNotes.push('Icy Arrows: +1d10 cold'); }
                        extraNotes.push('Effects are guaranteed on a crit.');
                    }
                    if (/magic/i.test(arrowSpec) && Number(lvl) >= 8) extraNotes.push('Arcane Shot: this arrow is magical.');
                    if (/support/i.test(arrowSpec) && Number(lvl) >= 8) extraNotes.push('Effects are doubled on a crit.');
                    const { hit: arrowHit, damage: arrowDmg } = applyOverrides(def.autoHit ? null : bowHit, damageFormula);
                    const arrowAttack = {
                        id: invItem.id,
                        name: `${def.name} Arrow`,
                        range: def.rangeLabel || rangeStr,
                        hit: arrowHit,
                        damage: arrowDmg,
                        type: def.type || 'Piercing',
                        save: def.saveType ? { type: def.saveType, dc: asDC } : null,
                        notes: [...extraNotes, ...(def.notes || [])],
                        onUse: () => setCharacter(prev => ({ ...prev, inventory: prev.inventory.map((entry: any) => entry.id === invItem.id ? { ...entry, quantity: Math.max(0, Number(entry.quantity) - 1) } : entry).filter((entry: any) => entry.id !== invItem.id || Number(entry.quantity) > 0) })),
                        source: { name: `${def.name} Arrow`, desc }
                    };
                    (arrowAttack as any).modifiers = getAttackModifiers(arrowAttack);
                    attacks.push(arrowAttack);
                }
            });
        }

        character.inventory.forEach(item => {
            if (!item.equipped || !item.damage || item.id.startsWith('as-arrow-')) return;

            const properties = item.properties?.map(p => typeof p === 'string' ? p : p.name) || [];
            const isFinesse = properties.includes('Finesse');
            const isThrown = item.isThrown || properties.includes('Thrown') || (item.range && item.weapon_range !== 'Ranged' && !item.weapon_category?.toLowerCase().includes('ranged'));
            const isReach = properties.includes('Reach');
            const isRanged = item.weapon_range === 'Ranged' || item.weapon_category?.toLowerCase().includes('ranged') || item.equipment_category?.name?.toLowerCase().includes('ranged') || properties.includes('Ammunition');
            const monkBase = item.base_item ? Library.getItem(item.base_item) : Library.getItem(item.index || '');
            const monkProperties = [...(item.properties || []), ...((monkBase as any)?.properties || [])]
                .map((property: any) => String(typeof property === 'string' ? property : property?.name || property?.index || '').toLowerCase());
            const isMonkWeapon = item.isMonkWeapon || item.isKenseiWeapon || (monk && !isRanged && (
                String(item.weapon_category || '').toLowerCase().includes('simple')
                || /whip/i.test(String(item.name || ''))
                || monkProperties.some((property: string) => property.includes('light'))
                || monkProperties.some((property: string) => property.includes('simple'))
            ));

            // Special Attack Modifiers
            const isMagic = Boolean((item as any).is_magic || item.requires_attunement || (item.modifiers && item.modifiers.length > 0) || item.isInfusion);
            const hasBattleReady = (character.classFeatures || []).some((feature: any) => /battle ready/i.test(feature.name || ''));
            const canUseInt = (item.isBattleReady || hasBattleReady) && isMagic;
            const canUseCha = item.isHexWeapon || item.isPactWeapon;
            const canUseWis = item.isShillelagh;

            let statMod = isRanged ? dexMod : strMod;
            if (isFinesse || isMonkWeapon) statMod = Math.max(statMod, dexMod);
            if (canUseInt) statMod = Math.max(statMod, intMod);
            if (canUseCha) statMod = Math.max(statMod, chaMod);
            if (canUseWis) statMod = Math.max(statMod, wisMod);

            let hitBonus = 0; let damageBonus = 0;
            item.modifiers?.forEach(mod => { if (mod.type === 'bonus') { if (mod.target === 'attack') hitBonus += Number(mod.value); if (mod.target === 'damage') damageBonus += Number(mod.value); } });

            const fightingStyles = character.classFeatures.filter(f => f.name.includes('Fighting Style'));
            let hasGWF = false;
            const hasGreatWeaponMaster = (character.feats || []).some((feat: any) => /great weapon master/i.test(feat.name || ''));
            let hasDueling = false;
            let hasTWF = false;
            let archeryBonus = 0;

            fightingStyles.forEach(fs => {
                const desc = fs.desc?.join(' ') || '';
                if (desc.includes('Archery') && (properties.includes('Ammunition') || (isRanged && item.range))) archeryBonus = 2;
                if (desc.includes('Dueling')) hasDueling = true;
                if (/great weapon fighting/i.test(`${fs.name || ''} ${desc}`)) hasGWF = true;
                if (desc.includes('Two-Weapon Fighting')) hasTWF = true;
            });

            let damageDice = item.damage.damage_dice;
            let damageType = item.isShillelagh ? 'Bludgeoning' : (typeof item.damage.damage_type === 'string' ? item.damage.damage_type : item.damage.damage_type.name);

            if (item.isShillelagh) {
                damageDice = '1d8';
            }
            if (damageDice !== '0' && isMonkWeapon) {
                const monkDieVal = parseInt(unarmedDie.slice(2));
                const weaponDieVal = parseInt(damageDice.match(/d(\d+)/)?.[1] || '0');
                if (monkDieVal > weaponDieVal) {
                    damageDice = unarmedDie;
                }
            }

            let baseRangeVal = isRanged ? (typeof item.range === 'string' ? item.range : (item.range ? `${item.range.normal}${item.range.long ? `/${item.range.long}` : ''} ft.` : '')) : (isReach ? '10 ft.' : '5 ft.');
            let rangeStr = baseRangeVal;

            if (typeof item.range === 'string' && !isRanged && item.range.includes('(')) {
                rangeStr = item.range;
            } else if (isThrown) {
                let tr = '';
                if (item.thrownRange) {
                    tr = item.thrownRange.includes('ft') ? item.thrownRange : `${item.thrownRange} ft.`;
                } else if (item.range) {
                    if (typeof item.range === 'string') {
                        if (item.range !== '5 ft.' && item.range !== '10 ft.') {
                            tr = item.range;
                        }
                    } else if (item.range.normal) {
                        tr = `${item.range.normal}${item.range.long ? `/${item.range.long}` : ''} ft.`;
                    }
                }

                if (tr && tr !== baseRangeVal) {
                    if (!isRanged) {
                        if (!rangeStr.includes(tr)) {
                            rangeStr = `${baseRangeVal} (${tr})`;
                        }
                    } else {
                        rangeStr = tr;
                    }
                }
            }

            const notes = [...(item.properties?.map(p => typeof p === 'string' ? p : p.name) || [])];

            // Heavy property check for small creatures
            const isSmall = character.race?.size === 'Small' || character.race?.size === 'Tiny';
            if (isSmall && notes.includes('Heavy')) {
                notes.push('Disadv (Small)');
            }

            if (item.isMonkWeapon) notes.push('Monk Weapon');
            if (item.isPactWeapon) notes.push('Pact Weapon');
            if (item.isKenseiWeapon) notes.push('Kensei Weapon');
            if (item.isHexWeapon) notes.push('Hex Weapon');
            if (item.isShillelagh) notes.push('Shillelagh');
            if (item.isBattleReady || (hasBattleReady && isMagic)) notes.push('Battle Ready');
            if (item.isInfusion) notes.push('Infusion');
            if (hasTWF) notes.push('Two-Weapon Fighting');
            if (isThrown && !notes.includes('Thrown')) notes.push('Thrown');
            const mastery = item.mastery ? (typeof item.mastery === 'string' ? item.mastery : item.mastery.name) : null;
            if (mastery) {
                const masteredWeapons = (character.choices || [])
                    .filter((choice: any) => choice.type === 'weapon_mastery')
                    .flatMap((choice: any) => Array.isArray(choice.value) ? choice.value : [choice.value]);
                const hasWeaponMastery = character.classFeatures.some(f => f.name.toLowerCase().includes('weapon mastery'))
                    || masteredWeapons.some((name: any) => String(name).toLowerCase() === item.name.toLowerCase());
                if (hasWeaponMastery) { /* shown as a mastery modifier below */ }
            }

            let itemHitBonus = 0; let itemDamageBonus = 0; let itemExtraDamageDice: string[] = [];
            const riderDamageTypes = new Set<string>();
            item.modifiers?.forEach(mod => {
                if (mod.type === 'bonus') {
                    if (mod.target === 'attack') itemHitBonus += Number(mod.value) || 0;
                    if (mod.target === 'damage') {
                        const parsed = parseDamageBonus(mod.value);
                        itemDamageBonus += parsed.flat;
                        itemExtraDamageDice.push(...parsed.dice);
                    }
                }
            });
            (item.effects || []).forEach((effect: any) => {
                if (effect?.type !== 'attack_rider') return;
                if (effect.requires_toggle && !character.activeConditions?.[effect.requires_toggle]) return;
                if (effect.on === 'natural_20') {
                    if (effect.damage) notes.push(`${effect.damage} ${effect.damage_type || ''} on a natural 20`.trim());
                    return;
                }
                if (effect.vs) {
                    if (effect.damage) notes.push(`${effect.damage} ${effect.damage_type || ''} vs ${effect.vs}`.trim());
                    return;
                }
                const parsed = parseDamageBonus(effect.damage || '0');
                itemDamageBonus += parsed.flat;
                itemExtraDamageDice.push(...parsed.dice);
                if (effect.damage_type) riderDamageTypes.add(String(effect.damage_type));
                if (effect.damage) notes.push(`${effect.name || 'Rider'} ${effect.damage}${effect.damage_type ? ` ${effect.damage_type}` : ''}`);
            });

            const isTwoHanded = Boolean(item.wieldedTwoHanded || notes.includes('Two-Handed') || properties.some((p: any) => typeof p === 'string' ? p.toLowerCase().includes('two-handed') : (p?.name || '').toLowerCase().includes('two-handed')));
            const isOneHanded = !isTwoHanded;
            const isRangedWeapon = Boolean(isRanged || properties.some((p: any) => typeof p === 'string' ? p.toLowerCase().includes('ammunition') || p.toLowerCase().includes('ranged') : (p?.name || '').toLowerCase().includes('ammunition')));
            const isMeleeWeapon = !isRangedWeapon;

            let extraAttackBonus = 0;
            let extraDamageBonus = 0;
            let extraDamageDice: string[] = [];

            activeModifiers.forEach(m => {
                if (m.type === 'bonus' || m.type === 'stat_bonus') {
                    const stat = (m.stat || m.target || '').toLowerCase();
                    const passesRule = checkModifierRule(m, { isOneHanded, isTwoHanded, isMeleeWeapon, isRangedWeapon, versatileDamage: item.versatileDamage, weaponName: item.name, baseItemName: (item as any).base_item ? Library.getItem((item as any).base_item)?.name : '' });

                    if (passesRule) {
                        const valStr = m.value !== undefined ? m.value : (m.bonus !== undefined ? m.bonus : m.die);

                        // ATTACK BONUSES
                        if (stat === 'attack' || stat === 'weapon_attack') {
                            extraAttackBonus += Number(valStr) || 0;
                        } else if (stat === 'ranged_attack' && isRangedWeapon) {
                            extraAttackBonus += Number(valStr) || 0;
                        } else if (stat === 'melee_attack' && isMeleeWeapon) {
                            extraAttackBonus += Number(valStr) || 0;
                        } else if (stat === 'one_handed_attack' && isOneHanded) {
                            extraAttackBonus += Number(valStr) || 0;
                        } else if (stat === 'two_handed_attack' && isTwoHanded) {
                            extraAttackBonus += Number(valStr) || 0;
                        }

                        // DAMAGE / BONUS DAMAGE
                        const isDamageStat = (
                            stat === 'weapon_damage' || stat === 'damage' || stat === 'bonus_damage' ||
                            (stat === 'melee_damage' && isMeleeWeapon) ||
                            (stat === 'ranged_damage' && isRangedWeapon) ||
                            (stat === 'one_handed_damage' && isOneHanded) ||
                            (stat === 'two_handed_damage' && isTwoHanded) ||
                            (stat === 'one_handed_melee_damage' && isOneHanded && isMeleeWeapon) ||
                            (stat === 'two_handed_melee_damage' && isTwoHanded && isMeleeWeapon)
                        );

                        if (isDamageStat) {
                            const parsed = parseDamageBonus(valStr);
                            extraDamageBonus += parsed.flat;
                            extraDamageDice.push(...parsed.dice);
                        }
                    }
                }
            });

            const proficiencyNames = [
                ...character.classes.flatMap((c, index) => getClassProficiencies(c, index === 0).map((entry: any) => entry.name)),
                ...(character.race?.starting_proficiencies || []).map((entry: any) => entry.name),
                ...activeModifiers.filter((m: any) => m.type === 'proficiency' && m.category === 'weapon').map((m: any) => m.target),
            ].map((name: any) => String(name || '').toLowerCase());
            const weaponBaseName = String((item as any).base_item ? (Library.getItem((item as any).base_item)?.name || '') : item.name).toLowerCase();
            const weaponCategory = String(item.weapon_category || '').toLowerCase();
            const isWeaponProficient = Boolean(item.isMonkWeapon || item.isPactWeapon || item.isKenseiWeapon)
                || proficiencyNames.some(name => name.includes(weaponCategory) && weaponCategory.length > 0)
                || proficiencyNames.some(name => name.includes(String(item.name || '').toLowerCase()) || (weaponBaseName && name.includes(weaponBaseName)));
            const baseHit = (isWeaponProficient ? prof : 0) + statMod + itemHitBonus + archeryBonus + extraAttackBonus;
            if (!isWeaponProficient) notes.push('Not Proficient');

            const isWieldingTwoHanded = item.wieldedTwoHanded || notes.includes('Two-Handed');

            let currentDamageDice = damageDice;
            if (isWieldingTwoHanded && item.versatileDamage) {
                currentDamageDice = item.versatileDamage.damage_dice;
            }

            const allExtraDice = [...itemExtraDamageDice, ...extraDamageDice];
            const isHeavyWeapon = properties.some((property: any) => /heavy/i.test(typeof property === 'string' ? property : property?.name || ''));
            const gwmDamageBonus = hasGreatWeaponMaster && isHeavyWeapon ? prof : 0;
            const totalFlatDmgMod = statMod + itemDamageBonus + extraDamageBonus + (hasDueling && !isWieldingTwoHanded ? 2 : 0) + gwmDamageBonus;

            const baseDamage = combineDamageParts(currentDamageDice, totalFlatDmgMod, allExtraDice);
            const { hit: finalHit, damage: finalDamage } = applyOverrides(baseHit, baseDamage);

            const finalNotes = [...notes];
            if (hasGWF && isWieldingTwoHanded && !isRanged) {
                finalNotes.push('GWF (Reroll 1-2)');
            }
            if (item.wieldedTwoHanded) {
                finalNotes.push('Two-Handed');
            }
            if (gwmDamageBonus > 0) {
                finalNotes.push(`Great Weapon Master: +${prof} damage`);
            }

            let displayDamage = finalDamage === '0' ? 'None' : finalDamage;
            const isPugilistWeapon = String(monk?.definition?.index || '').toLowerCase() === 'pugilist' && isMonkWeapon;
            if (character.activeConditions?.haymaker && isPugilistWeapon) {
                const dieMax = parseInt(String(currentDamageDice).match(/d(\d+)/)?.[1] || '0');
                displayDamage = String((dieMax || unarmedDieVal) + totalFlatDmgMod);
                finalNotes.push('Haymaker: disadvantage, maximum damage');
            }
            if (isThrown && item.thrownDamage && item.thrownDamage !== currentDamageDice) {
                const thrownBase = combineDamageParts(item.thrownDamage, totalFlatDmgMod, allExtraDice);
                const { damage: finalThrownDamage } = applyOverrides(null, thrownBase);
                displayDamage = `${finalDamage} / ${finalThrownDamage}`;
            }

            let attackName = item.name;
            if (item.wieldedTwoHanded && item.versatileDamage) {
                attackName = `${item.name} (Two-Handed)`;
            }

            const activeRite = character.activeRite && character.activeRite.weaponId === item.id ? character.activeRite : null;
            let riteDamage = displayDamage;
            const cardRiders = (character.activeCards || []).filter((card: any) => ['Death', 'The Sun'].includes(card.name));
            cardRiders.forEach((card: any) => {
                const rider = card.name === 'Death' ? { damage: '4d10', type: 'Necrotic' } : { damage: '1d10', type: 'Radiant' };
                riteDamage = `${riteDamage} + ${rider.damage} ${rider.type}`;
            });
            if (activeRite) {
                const bhClass = (character.classes || []).find((cls: any) => cls.definition?.index === 'blood-hunter');
                const sundering = /ghostslayer/i.test(String(bhClass?.subclass?.name || '')) && Number(bhClass?.level || 0) >= 11;
                riteDamage = `${displayDamage} + ${activeRite.die}${sundering ? ` + ${activeRite.die}` : ''} ${activeRite.damageType}`;
                finalNotes.push(`${activeRite.name}: +${activeRite.die}${sundering ? ` + ${activeRite.die} (Brand of Sundering)` : ''} ${activeRite.damageType} (magical)${activeRite.name === 'Rite of the Dawn' ? '; +1 die vs undead' : ''}`);
            }
            const weaponAttack = {
                id: item.id,
                name: attackName,
                range: rangeStr,
                hit: finalHit,
                damage: riteDamage,
                type: [damageType, ...Array.from(riderDamageTypes)].join(' + '),
                attackCount: item.isPactWeapon ? Math.max(attackCount, pactAttackCount) : attackCount,
                notes: finalNotes,
                source: item
            };
            (weaponAttack as any).modifiers = getAttackModifiers(weaponAttack);
            if (featureNamesLower.includes('arcane jolt') && (item.is_magic || item.requires_attunement || item.isPactWeapon || (item.modifiers && item.modifiers.length > 0))) {
                (weaponAttack as any).modifiers.push({ name: 'Arcane Jolt', desc: `On a magic-weapon hit: add ${character.level >= 15 ? '4d6' : '2d6'} Force damage or heal that amount; INT uses per Long Rest.` });
            }
            const masteryName = mastery ? (typeof item.mastery === 'string' ? item.mastery : item.mastery.name) : null;
            const masteredWeapons = (character.choices || [])
                .filter((choice: any) => choice.type === 'weapon_mastery')
                .flatMap((choice: any) => Array.isArray(choice.value) ? choice.value : [choice.value]);
            const masteryBaseName = item.base_item ? (Library.getItem(item.base_item)?.name || item.base_item) : '';
            const masteryCandidates = [item.name, item.index, item.base_item, masteryBaseName].filter(Boolean).map((value: any) => String(value).toLowerCase());
            if (masteryName && masteredWeapons.some((name: any) => masteryCandidates.includes(String(name).toLowerCase()))) {
                (weaponAttack as any).mastery = {
                    ...getWeaponMasteryData(masteryName, prof, strMod, dexMod),
                    hit: finalHit,
                    damage: riteDamage,
                };
                (weaponAttack as any).tacticalMaster = (character.classFeatures || []).some((feature: any) => /tactical master/i.test(feature.name || ''));
            }
            attacks.push(weaponAttack);
        });

        character.spells.forEach(spell => {
            const desc = spell.desc?.join(' ').toLowerCase() || '';
            if (Boolean(spell.attack_type) || desc.includes('spell attack')) {
                let dmgStr = getSpellDamageString(spell, character.level, getSpellCastLevel(character, spell));

                let spellFlatBonus = 0;
                let spellExtraDice: string[] = [];
                let spellAttackBonus = 0;

                activeModifiers.forEach(m => {
                    if (m.type === 'bonus' || m.type === 'stat_bonus') {
                        const stat = (m.stat || m.target || '').toLowerCase();
                        if (checkModifierRule(m, { isSpell: true })) {
                            const valStr = m.value !== undefined ? m.value : (m.bonus !== undefined ? m.bonus : m.die);
                            if (stat === 'spell_attack') {
                                spellAttackBonus += Number(valStr) || 0;
                            } else if (stat === 'spell_damage' || stat === 'bonus_damage' || stat === 'damage') {
                                const parsed = parseDamageBonus(valStr);
                                spellFlatBonus += parsed.flat;
                                spellExtraDice.push(...parsed.dice);
                            }
                        }
                    }
                });

                // Data-declared spell damage bonuses (e.g. Agonizing Blast).
                const spellDamageBonuses = character.classFeatures
                    .flatMap(feature => feature.effects || [])
                    .filter((effect: any) => {
                        if (effect.type !== 'spell_damage_bonus') return false;
                        const chosenCantrip = effect.name ? character.invocationCantrips?.[effect.name] : undefined;
                        const targetSpell = chosenCantrip || effect.spell;
                        return !targetSpell || String(targetSpell).toLowerCase() === spell.name.toLowerCase();
                    });
                spellDamageBonuses.forEach((effect: any) => {
                    if (effect.ability) spellFlatBonus += calculateModifier(getStat(effect.ability));
                    else spellFlatBonus += Number(effect.value || 0);
                });

                // Draconic Sorcery Elemental Affinity: add CHA to one damage
                // roll of a spell matching the chosen element.
                const affinityChoice = (character.choices || []).find((choice: any) =>
                    /elemental affinity/i.test(choice.label || '') && choice.value
                );
                const affinityType = String(affinityChoice?.value || '').toLowerCase();
                const spellDamageType = String((spell as any).damage?.damage_type?.name || (spell as any).damage?.damage_type || '').toLowerCase();
                if (affinityType && spellDamageType === affinityType) {
                    spellFlatBonus += chaMod;
                }
                const hasEmpoweredEvocation = (character.classFeatures || []).some((feature: any) => /empowered evocation/i.test(feature.name || ''));
                const spellSchool = String((spell as any).school?.name || (spell as any).school || '').toLowerCase();
                if (hasEmpoweredEvocation && spellSchool === 'evocation') {
                    spellFlatBonus += intMod;
                }
                const featureNamesLower = (character.classFeatures || []).map((feature: any) => String(feature.name || '').toLowerCase());
                const hasArcaneFirearm = featureNamesLower.includes('arcane firearm');
                const hasAlchemicalSavant = featureNamesLower.includes('alchemical savant');
                const hasGuidedPrecision = featureNamesLower.includes('guided precision');
                if (hasArcaneFirearm) spellExtraDice.push('1d8');
                if (hasAlchemicalSavant && ['acid','fire','poison'].includes(spellDamageType)) spellFlatBonus += intMod;
                if (hasGuidedPrecision && /cartographer/i.test(String(character.classes?.[0]?.subclass?.name || '')) && /cartographer/i.test(String((spell as any).grantedBy || ''))) spellFlatBonus += intMod;

                const dc = (spell as any).dc?.dc_type?.name?.substring(0, 3).toUpperCase();
                const spellAbility = (spell as any).spellcastingAbility as AbilityName | undefined;
                const spellCastMod = spellAbility ? calculateModifier(getStat(spellAbility)) : spellMod;
                const minimumDamageDie = activeModifiers
                    .filter((effect: any) => effect.type === 'damage_die_min' && String(effect.damage_type || '').toLowerCase() === String((spell as any).damage?.damage_type?.name || '').toLowerCase())
                    .reduce((max: number, effect: any) => Math.max(max, Number(effect.value || 0)), 0);
                const spellDamageFormula = resolveDamageFormula(combineDamageParts(dmgStr || '', spellFlatBonus, spellExtraDice), spellCastMod, Number(character.classes?.[0]?.definition?.hit_die || 8));
                const combinedSpellDmg = minimumDamageDie > 1 ? appendMinDie(spellDamageFormula, minimumDamageDie) : spellDamageFormula;
                const spellAttackValue = prof + spellCastMod + spellAttackBonus;
                const spellSaveValue = 8 + prof + spellCastMod + extraSpellSave + (innateSorceryActive ? 1 : 0);
                const { hit: spellHit, damage: spellDmg } = applyOverrides(spellAttackValue, combinedSpellDmg || 'See Desc');

                let spellAttackCount = 1;
                if (spell.name === 'Eldritch Blast') {
                    const lvl = character.level;
                    if (lvl >= 17) spellAttackCount = 4;
                    else if (lvl >= 11) spellAttackCount = 3;
                    else if (lvl >= 5) spellAttackCount = 2;
                } else if (/scorching ray/i.test(spell.name)) {
                    spellAttackCount = Math.max(3, 3 + Math.max(0, getSpellCastLevel(character, spell) - 2));
                }

                const spellAttackObj = {
                    id: spell.index,
                    name: spell.name,
                    range: spell.range,
                    hit: spellHit,
                    save: dc ? { dc: spellSaveValue, type: dc } : null,
                    damage: spellDmg,
                    type: spell.damage?.damage_type?.name || 'Magic',
                    attackCount: spellAttackCount,
                    notes: [spell.level === 0 ? 'Cantrip' : `Lvl ${getSpellCastLevel(character, spell)}`],
                    source: spell
                };
                (spellAttackObj as any).modifiers = getAttackModifiers(spellAttackObj);
                attacks.push(spellAttackObj);
            }
        });
        // Feature, species and feat actions. These include non-damage actions
        // such as Petrifying Gaze, Healing Hands or Draconic Cry.
        const actionSources = [
            ...((character.race as any)?.traits || []),
            ...((character.subrace as any)?.traits || []),
            ...(character.classFeatures || []),
            ...(character.feats || []),
        ];
        const seenFeatureActions = new Set<string>();
        actionSources.forEach((feature: any) => {
            (feature.effects || []).forEach((effect: any, idx: number) => {
                if (!['action', 'bonus_action', 'reaction'].includes(effect.type)) return;
                const scaling = effect.scaling?.values || effect.scaling;
                const scaled = scaling && !Array.isArray(scaling)
                    ? Object.keys(scaling).map(Number).filter(level => level <= character.level).sort((a, b) => a - b).map(level => scaling[level]).pop()
                    : effect.damage;
                const saveAbility = String(effect.save_ability || effect.save?.ability || 'con').toLowerCase() as AbilityName;
                let saveDC = 8 + prof + calculateModifier(getStat(saveAbility));
                const rawDC = String(effect.save_dc ?? effect.save?.dc ?? '').trim();
                if (/^\d+$/.test(rawDC)) saveDC = Number(rawDC);
                else if (rawDC) {
                    let computed = 0;
                    rawDC.toLowerCase().split('+').map(part => part.trim()).forEach(part => {
                        if (/^\d+$/.test(part)) computed += Number(part);
                        else if (part === 'pb' || part === 'proficiency') computed += prof;
                        else if (['str','dex','con','int','wis','cha'].includes(part)) computed += calculateModifier(getStat(part as AbilityName));
                    });
                    if (computed > 0) saveDC = computed;
                }
                const hasSave = Boolean(effect.save_ability || effect.save?.ability || rawDC);
                const actionName = String(effect.name || feature.name).replace(/^(Blood Curses|Crimson Rites|Mutagen Formulas):\s*/i, '');
                if (/breath weapon|dragon wings/i.test(actionName)) return;
                const actionKey = `${String(actionName).toLowerCase()}|${String(effect.type || '').toLowerCase()}`;
                if (seenFeatureActions.has(actionKey)) return;
                seenFeatureActions.add(actionKey);
                const isFlurry = /flurry of blows/i.test(actionName);
                const isPatient = /patient defense/i.test(actionName);
                const isStep = /step of the wind/i.test(actionName);
                const isDeflect = /deflect attacks/i.test(actionName);
                const isHandOfHealing = /hand of healing/i.test(actionName);
                const isHealingHands = /healing hands/i.test(actionName);
                const isAbjure = /abjure foes/i.test(actionName);
                const heightenedFocus = (character.classFeatures || []).some((entry: any) => /heightened focus/i.test(entry.name || ''));
                const monkActionDescription = isHealingHands
                    ? `Magic action; once per Long Rest, restore ${prof}d4 HP.`
                    : isHandOfHealing
                    ? `Magic action; spend 1 Focus Point to restore ${character.level >= 17 ? '1d12' : character.level >= 11 ? '1d10' : character.level >= 5 ? '1d8' : '1d6'} + ${wisMod} HP.`
                    : isFlurry
                    ? `Spend 1 Focus Point to make ${heightenedFocus ? 'three' : 'two'} Unarmed Strikes as a Bonus Action.`
                    : isPatient
                        ? 'Take the Disengage action as a Bonus Action; spend 1 Focus Point to also take Dodge. With Heightened Focus, gain temporary HP when you spend Focus.'
                        : isStep
                            ? 'Take the Dash action as a Bonus Action; spend 1 Focus Point to also take Disengage, which doubles your jump distance.'
                            : isDeflect
                                ? `Reduce damage by 1d10 + DEX + Monk level (1d10 + ${dexMod} + ${character.level}).`
                                : effect.description;
                const isDivineSpark = /divine spark/i.test(actionName);
                const isSecondWind = /^second wind$/i.test(actionName);
                const secondWindClassLevel = Number((character.classes || []).find((cls: any) => cls.definition?.index === 'fighter')?.level || 0);
                const divineSparkDice = isDivineSpark ? (character.level >= 13 ? 3 : character.level >= 7 ? 2 : 1) : 0;
                const usage = character.featureUsage?.[actionName];
                const featureUseKey = /^(Share Destiny|Ask the Cards)$/i.test(actionName) && usage ? actionName : undefined;
                const resourceCost = effect.cost?.resource ? { resource: String(effect.cost.resource), amount: Number(effect.cost.amount || 1) } : undefined;
                attacks.push({
                    id: `feature-action-${feature.index || feature.name}-${idx}`,
                    name: actionName,
                    range: isDivineSpark ? '30 ft.' : (effect.range || '-'),
                    hit: null,
                    save: isAbjure ? { dc: spellSave, type: 'WIS' } : (isDivineSpark ? { dc: spellSave, type: 'CON' } : (hasSave ? { dc: saveDC, type: String(effect.save_ability || effect.save?.ability || 'CON').toUpperCase() } : null)),
                    damage: isAbjure
                        ? '-'
                        : isHealingHands
                            ? `${prof}d4`
                            : isHandOfHealing
                                ? `${character.level >= 17 ? '1d12' : character.level >= 11 ? '1d10' : character.level >= 5 ? '1d8' : '1d6'} + ${wisMod}`
                                : isSecondWind
                                    ? `1d10 + ${secondWindClassLevel}`
                                    : isDivineSpark
                                        ? `${divineSparkDice}d8 + ${wisMod}`
                                        : (scaled || effect.damage || '-'),
                    type: isAbjure ? 'Wisdom' : (isHealingHands || isHandOfHealing || isSecondWind ? 'Healing' : (isDivineSpark ? 'Radiant / Necrotic' : (effect.damage_type || (effect.type === 'action' ? 'Action' : effect.type === 'reaction' ? 'Reaction' : 'Bonus Action')))),
                    healing: isSecondWind || isHandOfHealing || isHealingHands,
                    notes: isDivineSpark
                        ? ['Channel Divinity: 1d8 + WIS at level 2, 2d8 at level 7, 3d8 at level 13; CON save for half.']
                        : /experimental elixir/i.test(actionName)
                            ? ['Roll 1d6: 1 Healing, 2 Swiftness, 3 Resilience, 4 Boldness, 5 Flight, 6 Transformation.']
                            : (monkActionDescription ? [monkActionDescription] : []),
                    source: {
                        ...feature,
                        name: actionName,
                        desc: [isDivineSpark ? 'Channel Divinity: 1d8 + WIS at level 2, 2d8 at level 7, 3d8 at level 13; CON save for half.' : (monkActionDescription || '')],
                        activationType: effect.type,
                        maxUses: usage?.max,
                    },
                    useKey: featureUseKey,
                    resourceCost,
                });
            });
        });

        if ((character.classFeatures || []).some((feature: any) => /spell-storing item/i.test(feature.name || ''))) {
            const storedName = character.spellStoringItem?.spell;
            if (storedName) {
                const storageKey = Object.keys(character.featureUsage || {}).find(key => /^Spell-Storing Item/i.test(key));
                const storage = storageKey ? character.featureUsage[storageKey] : null;
                attacks.push({
                    id: 'spell-storing-item',
                    name: `Spell-Storing Item: ${storedName}`,
                    range: 'Touch',
                    hit: null,
                    damage: '-',
                    type: 'Artificer',
                    notes: [`Cast ${storedName} from the stored item. Spend uses in the Spell-Storing widget.`],
                    source: { name: 'Spell-Storing Item', activationType: 'action', desc: ['The stored spell can be cast by the holder without expending a spell slot.'] },
                });
            }
        }
        if ((character.replicatedItems || []).length > 0) {
            attacks.push({
                id: 'replicated-items',
                name: 'Replicated Magic Items',
                range: '-',
                hit: null,
                damage: '-',
                type: 'Artificer',
                notes: [character.replicatedItems.filter(Boolean).join(', ')],
                source: { name: 'Replicate Magic Item', activationType: 'action', desc: ['Items created from your known plans.'] },
            });
        }

        const bloodHunterClass = (character.classes || []).find((cls: any) => cls.definition?.index === 'blood-hunter');
        if (bloodHunterClass) {
            const bhRow = ((bloodHunterClass.definition as any)?.level_table || []).find((row: any) => row.level === bloodHunterClass.level);
            const hemocraftDie = bhRow?.class_specific?.hemocraft_die || '1d4';
            attacks.filter((attack: any) => attack.resourceCost?.resource === 'Blood Maledict' && !/amplify/i.test(String(attack.name))).forEach((attack: any) => {
                attacks.push({
                    ...attack,
                    id: `${attack.id}-amplify`,
                    name: `${attack.name} (Amplify)`,
                    notes: [...(attack.notes || []), `Amplify: take ${hemocraftDie} necrotic (ignores resistance and temp HP).`],
                    onUse: () => {
                        roll(hemocraftDie, 'Blood Maledict Amplify', (result) => {
                            setCharacter(prev => ({ ...prev, currentHp: Math.max(0, Number(prev.currentHp) - result.total) }));
                        });
                    },
                });
            });
        }
        const pugilistClass = (character.classes || []).find((cls: any) => cls.definition?.index === 'pugilist');
        if (pugilistClass) {
            const pugLevel = Number(pugilistClass.level || 0);
            const conModPug = calculateModifier(getStat('con'));
            const moxie = character.featureUsage?.['Moxie'];
            const featureBy = (name: string) => (character.classFeatures || []).find((feature: any) => String(feature.name).toLowerCase() === name.toLowerCase());
            const addPug = (name: string, activationType: string, moxieCost: number, description: string, onUse?: () => void, useKey?: string) => {
                const existing = attacks.find(attack => String(attack.name).toLowerCase() === name.toLowerCase());
                if (existing) {
                    existing.moxieCost = moxieCost;
                    existing.onUse = onUse;
                    existing.useKey = useKey;
                    if (useKey) (existing.source as any).maxUses = character.featureUsage?.[useKey]?.max || 1;
                    return;
                }
                attacks.push({
                    id: `pugilist-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
                    name, range: '-', hit: null, damage: '-', type: 'Pugilist',
                    notes: [description], moxieCost, onUse, useKey,
                    source: { name, activationType, desc: [description], maxUses: useKey ? (character.featureUsage?.[useKey]?.max || 1) : undefined },
                });
            };
            addPug('Brace Up', 'bonus_action', 1, 'Spend 1 Moxie: gain temporary HP (1d8 + CON).', () => {
                roll(`1d8+${conModPug}`, 'Brace Up Temporary HP', (result) => setCharacter(prev => ({
                    ...prev,
                    tempHp: Math.max(Number(prev.tempHp || 0), result.total),
                    pugilistHound: prev.pugilistHound && /dog\s*&\s*hound/i.test(String(pugilistClass.subclass?.name || '')) ? { ...prev.pugilistHound, tempHp: Math.max(Number((prev.pugilistHound as any).tempHp || 0), result.total) } : prev.pugilistHound,
                })));
            });
            addPug('The Old One-Two', 'bonus_action', 1, 'Spend 1 Moxie: make two unarmed strikes.', () => {
                const unarmed = attacks.find(attack => attack.name === 'Unarmed Strike');
                if (!unarmed) return;
                roll(`1d20${formatModifier(unarmed.hit)}`, 'Old One-Two Attack 1');
                roll(unarmed.damage, 'Old One-Two Damage 1');
                roll(`1d20${formatModifier(unarmed.hit)}`, 'Old One-Two Attack 2');
                roll(unarmed.damage, 'Old One-Two Damage 2');
                if (character.pugilistHound) roll(`1d20${formatModifier(prof + 3)}`, 'Old One-Two: Hound Bite');
            });
            addPug('Stick and Move', 'bonus_action', 1, 'Spend 1 Moxie: take the Dash or Shove action.', () => {
                setSelectedDetail({ name: 'Stick and Move', desc: ['Take the Dash or Shove action; your hound may move with you.'] } as any);
                if (character.pugilistHound) roll('1d20', 'Hound: Stick and Move');
            });
            addPug('Haymaker', 'bonus_action', 0, 'Toggle: pugilist weapon attacks have disadvantage and deal maximum damage.', () => {
                setCharacter(prev => {
                    const active = !prev.activeConditions?.haymaker;
                    const features = (prev.classFeatures || []).filter((feature: any) => feature.name !== 'Haymaker (Active)');
                    if (active) features.push({ index: 'haymaker-active', name: 'Haymaker (Active)', level: 5, source: 'Pugilist', desc: ['Pugilist attacks have disadvantage and deal maximum damage.'], effects: [] } as any);
                    return { ...prev, activeConditions: { ...(prev.activeConditions || {}), haymaker: active }, classFeatures: features };
                });
            });
            if (/arena royale/i.test(String(pugilistClass.subclass?.name || ''))) {
                const personaAdopted = Boolean(character.activeConditions?.['arena-persona']);
                addPug(personaAdopted ? 'Discard Persona' : 'Adopt Persona', 'bonus_action', 0, personaAdopted ? 'Discard your alternate persona.' : 'Adopt your alternate persona.', () => {
                    setCharacter(prev => {
                        const adopted = !prev.activeConditions?.['arena-persona'];
                        return { ...prev, activeConditions: { ...(prev.activeConditions || {}), 'arena-persona': adopted }, classFeatures: adopted ? [...(prev.classFeatures || []).filter((feature: any) => feature.name !== 'Persona Adopted'), { index: 'persona-adopted', name: 'Persona Adopted', level: 3, source: 'Arena Royale', desc: ['Alternate persona active.'], effects: [] } as any] : (prev.classFeatures || []).filter((feature: any) => feature.name !== 'Persona Adopted') };
                    });
                });
                addPug('Persona Point: Add STR to Charisma Check', 'feature', 0, 'Spend 1 Persona Point: add STR to a Charisma check while in persona.', () => {
                    setSelectedDetail({ name: 'Persona Point', desc: [`Add +${strMod} to a Charisma check.`] } as any);
                }, 'Persona Points');
                const personaPointRow = attacks.find(attack => /Persona Point: Add STR/i.test(String(attack.name)));
                if (personaPointRow) personaPointRow.requiresCondition = 'arena-persona';
            }
            if (Boolean(character.activeConditions?.['scrap-like-a-sleuth']) && /bloodhound bruisers/i.test(String(pugilistClass.subclass?.name || ''))) {
                addPug('End Scrap Like a Sleuth', 'bonus_action', 0, 'End the Scrap Like a Sleuth benefit.', () => {
                    setCharacter(prev => ({ ...prev, activeConditions: { ...(prev.activeConditions || {}), 'scrap-like-a-sleuth': false }, classFeatures: (prev.classFeatures || []).filter((feature: any) => feature.name !== 'Scrap Like a Sleuth (Active)') }));
                });
            }
            if (Boolean(character.activeConditions?.['dread-hand']) && /hand of dread/i.test(String(pugilistClass.subclass?.name || ''))) {
                addPug('End Dread Hand', 'bonus_action', 0, 'End the Dread Hand transformation.', () => {
                    setCharacter(prev => ({ ...prev, activeConditions: { ...(prev.activeConditions || {}), 'dread-hand': false }, classFeatures: (prev.classFeatures || []).filter((feature: any) => feature.name !== 'Dread Hand (Active)') }));
                });
                addPug('Dread Hand: Three Strikes', 'bonus_action', 2, 'Spend 2 Moxie: make three unarmed strikes.', () => {
                    const unarmed = attacks.find(attack => attack.name === 'Unarmed Strike');
                    if (!unarmed) return;
                    [1,2,3].forEach(index => roll(`1d20${formatModifier(unarmed.hit)}`, `Dread Hand Strike ${index}`));
                });
            }
            if (pugLevel >= 17) {
                addPug('Knock Out', 'feature', 1, 'Spend 1+ Moxie: 3d12 + PB + level versus remaining HP.', () => {
                    roll(`3d12+${prof}+${pugLevel}`, 'Knock Out');
                });
                addPug('Signature Move', 'action', 0, 'Jump up to your speed and attack with advantage; a hit is a critical and stuns.', () => {
                    setSelectedDetail({ name: 'Signature Move', desc: ['Jump up to your speed; attack with advantage. A hit is a critical and stuns until your next turn.'] } as any);
                });
            }
            const scrap = attacks.find(attack => /scrap like a sleuth/i.test(String(attack.name)));
            if (scrap) scrap.onUse = () => setCharacter(prev => ({ ...prev, activeConditions: { ...(prev.activeConditions || {}), 'scrap-like-a-sleuth': true }, classFeatures: [...(prev.classFeatures || []).filter((feature: any) => feature.name !== 'Scrap Like a Sleuth (Active)'), { index: 'scrap-like-a-sleuth-active', name: 'Scrap Like a Sleuth (Active)', level: 6, source: 'Bloodhound Bruisers', desc: ['Advantage against the chosen creature; +PB AC against its attacks.'], effects: [] } as any] }));
            const salty = attacks.find(attack => /salty salute/i.test(String(attack.name)));
            if (salty) salty.onUse = () => roll(`${unarmedDie}+${chaMod}`, 'Salty Salute Psychic Damage');
            if (/bloodhound bruisers/i.test(String(pugilistClass.subclass?.name || ''))) addPug('Detective Work', 'feature', 1, 'Spend 1 Moxie: advantage on an Investigation, Insight or Perception check.', () => {
                setSelectedDetail({ name: 'Detective Work', desc: ['Gain advantage on one Investigation, Insight or Perception check.'] } as any);
            });
            const unbreakable = addPug('Unbreakable', 'reaction', 1, 'Spend 1 Moxie: when reduced to 0 HP, set your HP to 1.', () => {
                setCharacter(prev => ({ ...prev, currentHp: 1 }));
            });
            const unbreakableRow = attacks.find(attack => /unbreakable/i.test(String(attack.name)));
            if (unbreakableRow) unbreakableRow.requiresZeroHp = true;
            addPug('Bloodied but Unbowed', 'reaction', 0, 'Once per short rest: regain all Moxie and gain temporary HP equal to level + CON.', () => {
                setCharacter(prev => ({
                    ...prev,
                    featureUsage: { ...prev.featureUsage, Moxie: { ...prev.featureUsage.Moxie, current: prev.featureUsage.Moxie.max } },
                    tempHp: Math.max(Number(prev.tempHp || 0), pugLevel + conModPug),
                }));
            }, 'Bloodied but Unbowed');
            addPug('Down but Not Out', 'feature', 0, 'Once per long rest: add PB to damage for 1 minute.', () => {
                setCharacter(prev => ({ ...prev, activeConditions: { ...(prev.activeConditions || {}), 'down-but-not-out': true }, classFeatures: [...(prev.classFeatures || []).filter((feature: any) => feature.name !== 'Down but Not Out (Active)'), { index: 'down-but-not-out-active', name: 'Down but Not Out (Active)', level: 9, source: 'Pugilist', desc: ['Add PB to damage for 1 minute.'], effects: [{ type: 'bonus', target: 'damage', value: prof }] } as any] }));
            }, 'Down but Not Out');
            if (Boolean(character.activeConditions?.['down-but-not-out'])) {
                addPug('End Down but Not Out', 'feature', 0, 'End the Down but Not Out damage bonus.', () => {
                    setCharacter(prev => ({ ...prev, activeConditions: { ...(prev.activeConditions || {}), 'down-but-not-out': false }, classFeatures: (prev.classFeatures || []).filter((feature: any) => feature.name !== 'Down but Not Out (Active)') }));
                });
            }
            if (/hand of dread/i.test(String(pugilistClass.subclass?.name || ''))) addPug('Dread Hand', 'bonus_action', 0, 'Once per short rest: dread hand for 1 minute.', () => {
                setCharacter(prev => ({ ...prev, activeConditions: { ...(prev.activeConditions || {}), 'dread-hand': true }, classFeatures: [...(prev.classFeatures || []).filter((feature: any) => feature.name !== 'Dread Hand (Active)'), { index: 'dread-hand-active', name: 'Dread Hand (Active)', level: 3, source: 'Hand of Dread', desc: ['Dread Hand transformation active.'], effects: [] } as any] }));
            }, 'Dread Hand');
            if (/arena royale/i.test(String(pugilistClass.subclass?.name || ''))) addPug('Work the Crowd', 'action', 0, 'Once per long rest: WIS save DC 8 + PB + STR.', () => {
                setSelectedDetail({ name: 'Work the Crowd', desc: [`WIS save DC ${8 + prof + strMod}.`] } as any);
            }, 'Work the Crowd');
            if (/piss\s*&\s*vinegar/i.test(String(pugilistClass.subclass?.name || ''))) {
                const dirtyTrick = (name: string, description: string) => addPug(name, name === 'Pocket Sand' ? 'bonus_action' : 'feature', 0, description, () => {
                    setCharacter(prev => ({ ...prev, featureUsage: { ...prev.featureUsage, Moxie: { ...prev.featureUsage.Moxie, current: Math.min(prev.featureUsage.Moxie.max, Number(prev.featureUsage.Moxie.current) + 1) } } }));
                }, name);
                dirtyTrick('Heelstomper', 'Dirty Trick: DEX save or speed halved. Regain 1 Moxie.');
                dirtyTrick('Low Blow', 'Dirty Trick: STR save or knocked prone. Regain 1 Moxie.');
                dirtyTrick('Pocket Sand', 'Dirty Trick: CON save or blinded until end of next turn. Regain 1 Moxie.');
            }
            const workCrowd = attacks.find(attack => /work the crowd/i.test(String(attack.name)));
            if (workCrowd) workCrowd.requiresCondition = 'arena-persona';
            const digDeep = attacks.find(attack => attack.name === 'Dig Deep');
            if (digDeep) {
                digDeep.onUse = () => setCharacter(prev => {
                    if (prev.activeConditions?.['dig-deep']) return prev;
                    const conditions = { ...(prev.activeConditions || {}), 'dig-deep': true };
                    const features = [...(prev.classFeatures || []).filter((feature: any) => feature.name !== 'Dig Deep (Active)'), { index: 'dig-deep-active', name: 'Dig Deep (Active)', level: 4, source: 'Pugilist', desc: ['Resistance to bludgeoning, piercing and slashing.'], effects: [{ type: 'resistance', value: 'Bludgeoning' }, { type: 'resistance', value: 'Piercing' }, { type: 'resistance', value: 'Slashing' }] } as any];
                    return { ...prev, activeConditions: conditions, classFeatures: features };
                });
            }
            if (Boolean(character.activeConditions?.['dig-deep'])) {
                addPug('End Dig Deep', 'bonus_action', 0, 'End Dig Deep and gain 1 exhaustion.', () => {
                    setCharacter(prev => {
                        const conditions = { ...(prev.activeConditions || {}) };
                        delete conditions['dig-deep'];
                        return { ...prev, activeConditions: conditions, classFeatures: (prev.classFeatures || []).filter((feature: any) => feature.name !== 'Dig Deep (Active)'), exhaustion: Number(prev.exhaustion || 0) + 1 };
                    });
                });
            }
            attacks.forEach((attack: any) => {
                const text = [...(Array.isArray(attack.source?.desc) ? attack.source.desc : [attack.source?.desc]), ...(attack.notes || [])].join(' ');
                const match = text.match(/spend\s+(\d+)\s+moxie/i);
                if (match) attack.moxieCost = Number(match[1]);
            });
            const dreadActivation = attacks.find(attack => String(attack.name) === 'Dread Hand');
            if (dreadActivation) dreadActivation.moxieCost = 0;
            attacks.forEach((attack: any) => { if (attack.useKey) { attack.source.maxUses = undefined; } });
            const crossCounter = attacks.find(attack => /cross counter/i.test(String(attack.name)));
            if (crossCounter) crossCounter.onUse = () => roll(`1d10+${strMod}+${pugLevel}`, 'Cross Counter Damage Reduction');
        }

        const cardMasterClass = (character.classes || []).find((cls: any) => cls.definition?.index === 'card-master');
        if (cardMasterClass) {
            const subclass = String(cardMasterClass.subclass?.name || '');
            if (/destiny caster/i.test(subclass)) {
                attacks.push({ id: 'spell-cards', name: 'Spell Cards Boost', range: 'Self', hit: null, save: { dc: spellSave + prof, type: 'CHA' }, damage: '6d8', type: 'Spell', notes: [`Spend 10 ft. of movement: spell DC ${spellSave + prof}, +6 damage dice, no attack roll (CHA save for half), enlarged area.`], source: { name: 'Spell Cards', activationType: 'bonus_action', desc: ['Boost one spell.'] } });
            }
            if (/support cards/i.test(subclass)) {
                attacks.push({ id: 'pick-two', name: 'Pick a Card (More Cards)', range: 'Self', hit: null, damage: '-', type: 'Card Master', notes: ['Use Pick a Card twice with one bonus action.'], onUse: () => { handlePickACard(false, undefined, 1, 2); }, source: { name: 'More Cards', activationType: 'bonus_action', desc: ['Draw two cards.'] } });
            }
            const cmLevel = Number(cardMasterClass.level);
            (character.cardFreeSpells || []).forEach((spell: string, index: number) => {
                attacks.push({ id: `card-free-spell-${index}`, name: `Free Cast: ${spell}`, range: '-', hit: null, damage: '-', type: 'Card Master', notes: ['Cast without expending a spell slot.'], onUse: () => setCharacter(prev => ({ ...prev, cardFreeSpells: (prev.cardFreeSpells || []).filter((_: any, i: number) => i !== index) })), source: { name: 'Card Master', activationType: 'action', desc: ['Granted by an instantaneous card.'] } });
            });
            attacks.push({ id: 'card-secure-vision', name: 'Secure the Vision (3 CP)', range: '30 ft.', hit: null, damage: '-', type: 'Card Master', notes: ['Spend 3 Choice Points to force a reroll, reduce AC, or protect an ally.'], resourceCost: { resource: 'Choice Points', amount: 3 }, source: { name: 'Secure the Vision', activationType: 'reaction', desc: ['Spend 3 Choice Points.'] } });
            if (cmLevel >= 10) attacks.push({ id: 'card-world', name: 'The World (3 CP)', range: 'Self', hit: null, damage: '-', type: 'Card Master', notes: ['Spend 3 Choice Points: choosing cards is free, duration limit lifted, Fool damage/stacks doubled while active.'], resourceCost: { resource: 'Choice Points', amount: 3 }, onUse: () => setCharacter(prev => ({ ...prev, activeCards: [...(prev.activeCards || []), { roll: 21, name: 'The World', duration: 'Scene', timestamp: Date.now() }] })), source: { name: 'The World', activationType: 'bonus_action', desc: ['Activate The World.'] } });
            if (/destiny caster/i.test(subclass) && cmLevel >= 8 && (character.featureUsage?.['Free Devil']?.current || 0) >= 0) {
                attacks.push({ id: 'card-free-devil', name: 'Free Devil', range: 'Self', hit: null, damage: '-', type: 'Card Master', notes: ['Draw The Devil for free once per long rest. Disabled while The Devil is active.'], onUse: () => { if ((character.activeCards || []).some((card: any) => card.name === 'The Devil')) return; setCharacter(prev => ({ ...prev, featureUsage: { ...prev.featureUsage, 'Free Devil': { ...prev.featureUsage['Free Devil'], current: Math.max(0, Number(prev.featureUsage['Free Devil']?.current || 0) - 1) } } })); handlePickACard(true, 'The Devil'); }, source: { name: 'More Powerful Card', activationType: 'bonus_action', desc: ['Free Devil draw.'] } });
            }
            ['Share Destiny', 'Ask the Cards', 'Guided Pull'].forEach(name => {
                const usage = character.featureUsage?.[name];
                if (!usage || attacks.some((attack: any) => attack.name === name)) return;
                attacks.push({ id: `card-resource-${name.toLowerCase().replace(/\s+/g, '-')}`, name, range: 'Self', hit: null, damage: '-', type: 'Card Master', notes: [name === 'Guided Pull' ? 'Spend a use to roll twice on Pick a Card and keep the better result.' : name === 'Ask the Cards' ? 'Ask the deck a question and interpret the answer.' : 'Share a card with an ally.'], useKey: name, maxUses: usage.max, source: { name, activationType: 'action', desc: [name] } });
            });
            const activeCardNames = new Set((character.activeCards || []).map((card: any) => card.name));
            if (activeCardNames.has('Wheel of Fortune')) attacks.push({ id: 'card-wheel', name: 'Wheel of Fortune (Reaction)', range: '60 ft.', hit: null, damage: '-', type: 'Card Master', notes: ['Roll a d20 and choose which d20 is used for a nearby attack, check or save.'], onUse: () => roll('1d20', 'Wheel of Fortune'), source: { name: 'Wheel of Fortune', activationType: 'reaction', desc: ['Reaction while active.'] } });
            if (activeCardNames.has('Justice')) attacks.push({ id: 'card-justice', name: 'Justice: Zone of Truth', range: '60 ft.', hit: null, damage: '2d10', type: 'Radiant', notes: ['At will while active; attackers take 2d10 radiant. ADV on Insight.'], source: { name: 'Justice', activationType: 'action', desc: ['Zone of Truth at will.'] } });
            if (activeCardNames.has('The Hanged Man')) attacks.push({ id: 'card-hanged', name: 'The Hanged Man (Reaction)', range: '30 ft.', hit: null, damage: '-', type: 'Card Master', notes: ['Halve damage another creature takes while resistance is active.'], source: { name: 'The Hanged Man', activationType: 'reaction', desc: ['Protect an ally.'] } });
            if (activeCardNames.has('Death')) attacks.push({ id: 'card-death-heal', name: 'Death: Kill Heal', range: 'Self', hit: null, damage: '2d10', type: 'Healing', notes: ['Regain 2d10 HP when a kill is scored with the Death rider.'], onUse: () => roll('2d10', 'Death: Regain HP'), source: { name: 'Death', activationType: 'feature', desc: ['Heal on kill.'] } });
            if (activeCardNames.has('Temperance')) attacks.push({ id: 'card-temperance', name: 'Temperance: Heal', range: 'Self', hit: null, damage: '2d10', type: 'Healing', notes: ['Regain 2d10 at the start of each turn; Lesser Restoration as a bonus action.'], onUse: () => roll('2d10', 'Temperance: Heal'), source: { name: 'Temperance', activationType: 'bonus_action', desc: ['Heal and restore.'] } });
            if (activeCardNames.has('The Star')) attacks.push({ id: 'card-star', name: 'The Star: Temp HP', range: '30 ft.', hit: null, damage: '-', type: 'Card Master', notes: ['Allies gain 10 temporary HP at the start of their turns.'], onUse: () => setCharacter(prev => ({ ...prev, tempHp: Math.max(Number(prev.tempHp || 0), 10) })), source: { name: 'The Star', activationType: 'feature', desc: ['Grant 10 temp HP.'] } });
            if (activeCardNames.has('The Devil')) attacks.push({ id: 'card-devil', name: 'The Devil: Hex', range: '90 ft.', hit: null, damage: '-', type: 'Card Master', notes: ['Cast Hex at 3rd level without a slot while active.'], source: { name: 'The Devil', activationType: 'bonus_action', desc: ['Free Hex.'] } });
            if (activeCardNames.has('The Moon')) attacks.push({ id: 'card-moon', name: 'The Moon: Mirror Image', range: 'Self', hit: null, damage: '-', type: 'Card Master', notes: ['Mirror Image at will; truesight 60 ft. while active.'], source: { name: 'The Moon', activationType: 'action', desc: ['Mirror Image at will.'] } });
        }

        const hasFeature = (name: string) => (character.classFeatures || []).some((feature: any) =>
            String(feature.name || '').toLowerCase().includes(String(name).toLowerCase())
            || (feature.effects || []).some((effect: any) => String(effect.name || '').toLowerCase().includes(String(name).toLowerCase())));
        const pushMonkAction = (action: any) => {
            if (attacks.some(existing => String(existing.name).toLowerCase() === String(action.name).toLowerCase())) return;
            attacks.push(action);
        };
        const focusDC = 8 + prof + wisMod;
        const monkDie = character.level >= 17 ? '1d12' : character.level >= 11 ? '1d10' : character.level >= 5 ? '1d8' : '1d6';
        if (hasFeature('stunning strike')) {
            pushMonkAction({
                id: 'monk-stunning-strike',
                name: 'Stunning Strike',
                range: '5 ft.',
                hit: null,
                save: { dc: focusDC, type: 'CON' },
                damage: '-',
                type: 'Focus',
                notes: ['Once per turn on a hit; spend 1 Focus Point. Failed save: Stunned until the start of your next turn.'],
                source: { name: 'Stunning Strike', activationType: 'action', desc: ['Once per turn on a hit, spend 1 Focus Point to force a CON save.'] },
            });
        }
        if (hasFeature('hand of harm')) {
            pushMonkAction({
                id: 'monk-hand-of-harm',
                name: 'Hand of Harm',
                range: '5 ft.',
                hit: null,
                save: null,
                damage: `${monkDie} + ${wisMod}`,
                type: 'Necrotic',
                notes: ['Once per turn on an Unarmed Strike hit; spend 1 Focus Point.'],
                source: { name: 'Hand of Harm', activationType: 'action', desc: ['Add Martial Arts die + WIS Necrotic damage to an Unarmed Strike.'] },
            });
        }
        const breathTrait = [...(character.race?.traits || []), ...(character.subrace?.traits || [])]
            .find((trait: any) => /breath weapon/i.test(trait.name || ''));
        if (breathTrait) {
            const breathDice = character.level >= 17 ? '4d10' : character.level >= 11 ? '3d10' : character.level >= 5 ? '2d10' : '1d10';
            pushMonkAction({
                id: 'dragonborn-breath-weapon',
                name: 'Breath Weapon',
                range: '15 ft. cone / 30 ft. line',
                hit: null,
                save: { dc: 8 + prof + conMod, type: 'DEX' },
                damage: breathDice,
                type: 'Fire',
                notes: ['Replace one attack; DEX save for half. Uses equal to Proficiency Bonus per Long Rest.'],
                source: { ...breathTrait, name: 'Breath Weapon', activationType: 'action', desc: ['Exhale elemental energy in a 15-ft. cone or 30-ft. line.'] },
            });
        }

        if (hasFeature('cunning strike')) {
            pushMonkAction({
                id: 'rogue-cunning-strike', name: 'Cunning Strike', range: 'Weapon', hit: null,
                save: { dc: 8 + prof + dexMod, type: 'Special' }, damage: '-', type: 'Special',
                notes: ['When you deal Sneak Attack damage, forgo dice for an effect. Saving throw DC 8 + DEX + PB.'],
                source: { name: 'Cunning Strike', activationType: 'action', desc: ['Trade Sneak Attack dice for a Cunning Strike effect.'] },
            });
        }
        if (hasFeature('dreadful strike')) {
            pushMonkAction({
                id: 'ranger-dreadful-strike', name: 'Dreadful Strike (once per turn)', range: 'Weapon', hit: null, save: null,
                damage: character.level >= 11 ? '2d8' : '2d6', type: 'Psychic',
                notes: ['Once per turn on a weapon hit; uses equal to WIS modifier per Long Rest.'],
                source: { name: 'Dreadful Strike', activationType: 'action', desc: ['Extra Psychic damage on one weapon hit.'] },
            });
        }
        if (hasFeature('sacred weapon')) {
            pushMonkAction({
                id: 'paladin-sacred-weapon', name: 'Sacred Weapon', range: 'Self', hit: null, save: null, damage: '-', type: 'Channel Divinity',
                notes: ['Spend 1 Channel Divinity use; add CHA modifier to attack rolls with one melee weapon for 10 minutes.'],
                source: { name: 'Sacred Weapon', activationType: 'action', desc: ['Imbue a melee weapon with positive energy.'] },
            });
        }
        if (hasFeature('smite of protection')) {
            pushMonkAction({
                id: 'paladin-smite-of-protection', name: 'Smite of Protection', range: 'Aura', hit: null, save: null, damage: '-', type: 'Divine Smite',
                notes: ['After Divine Smite, you and allies in your Aura of Protection have Half Cover until the start of your next turn.'],
                source: { name: 'Smite of Protection', activationType: 'action', desc: ['Protective half cover after Divine Smite.'] },
            });
        }
        character.customActions?.forEach(action => {
            let hit: number | null = null;
            let save: { type: string, dc: number } | null = null;

            if (action.saveDC !== undefined) {
                save = {
                    type: action.saveAbility?.toUpperCase() || 'DC',
                    dc: action.saveDC
                };
            } else if (action.hit !== undefined) {
                hit = action.hit;
            } else if (action.ability) {
                const mod = calculateModifier(getStat(action.ability));
                hit = (action.isProficient ? prof : 0) + mod + (action.bonus || 0);
            }

            let actionFlatBonus = 0;
            let actionExtraDice: string[] = [];
            activeModifiers.forEach(m => {
                if (m.type === 'bonus' || m.type === 'stat_bonus') {
                    const stat = (m.stat || m.target || '').toLowerCase();
                    if (checkModifierRule(m)) {
                        if (stat === 'damage' || stat === 'bonus_damage') {
                            const valStr = m.value !== undefined ? m.value : (m.bonus !== undefined ? m.bonus : m.die);
                            const parsed = parseDamageBonus(valStr);
                            actionFlatBonus += parsed.flat;
                            actionExtraDice.push(...parsed.dice);
                        }
                    }
                }
            });

            const combinedActionDmg = combineDamageParts(action.damage || '0', actionFlatBonus, actionExtraDice);
            const { hit: finalHit, damage: finalDamage } = applyOverrides(hit, combinedActionDmg);

            attacks.push({
                id: action.id,
                name: action.name,
                range: action.range || '-',
                hit: finalHit,
                save,
                damage: finalDamage,
                type: action.damageType || 'Other',
                notes: [action.type],
                source: action
            });
        });

        const battleMasterLevel = character.classes.reduce((level, cls) => /battle master/i.test(cls.subclass?.name || '') ? Math.max(level, cls.level) : level, 0);
        const superiorityDie = battleMasterLevel >= 18 ? '1d12' : battleMasterLevel >= 10 ? '1d10' : '1d8';
        const maneuverSaveAbilities: Record<string, string> = {
            'trip attack': 'STR',
            'pushing attack': 'STR',
            'disarming attack': 'STR',
            'menacing attack': 'WIS',
            'goading attack': 'WIS',
        };
        const noDamageManeuvers = new Set([
            'precision attack', 'tactical assessment', "commander's strike", 'parry', 'rally',
            'seize the initiative', 'ambush', 'commanding presence', 'bait and switch', 'evasive footwork',
        ]);
        const reactionManeuvers = new Set(['riposte', 'parry']);
        const bonusActionManeuvers = new Set(['rally']);
        const maneuverDC = 8 + prof + Math.max(strMod, dexMod);
        character.choices.filter((choice: any) => /maneuver/i.test(choice.label || '') && Array.isArray(choice.value)).forEach((choice: any) => {
            choice.value.forEach((maneuver: string, index: number) => {
                const key = String(maneuver).toLowerCase();
                const saveAbility = maneuverSaveAbilities[key];
                const isReaction = reactionManeuvers.has(key);
                const isBonusAction = bonusActionManeuvers.has(key);
                const description = maneuverDescriptions.get(key) || MANEUVER_DESCRIPTIONS[maneuver] || 'Battle Master maneuver. Expend a Superiority Die to use it.';
                attacks.push({
                    id: `maneuver-${choice.id}-${index}`,
                    name: maneuver,
                    range: '-',
                    hit: null,
                    save: saveAbility ? { dc: maneuverDC, type: saveAbility } : null,
                    damage: noDamageManeuvers.has(key) ? '-' : superiorityDie,
                    type: 'Maneuver',
                    notes: [description, saveAbility ? `${saveAbility} save DC ${maneuverDC}` : 'Superiority Die'],
                    source: {
                        name: maneuver,
                        desc: [description],
                        activationType: isReaction ? 'reaction' : isBonusAction ? 'bonus_action' : 'action',
                    },
                });
            });
        });

        character.inventory.forEach((item: any) => {
            if (!item.equipped) return;
            (item.effects || []).forEach((effect: any, index: number) => {
                if (effect.type !== 'action' && effect.type !== 'reaction' && effect.type !== 'bonus_action') return;
                const saveAbility = String(effect.save?.ability || effect.save_ability || effect.save_dc_ability || 'dex').toUpperCase();
                const rawDC = String(effect.save_dc ?? effect.save?.dc ?? effect.dc ?? '').trim();
                let saveDC = 13;
                if (rawDC.toLowerCase() === 'spell' || rawDC.toLowerCase() === 'spell_save_dc') saveDC = spellSave;
                else if (/^\d+$/.test(rawDC)) saveDC = Number(rawDC);
                else if (rawDC) {
                    let computed = rawDC.toLowerCase().startsWith('spell') ? spellSave : 0;
                    rawDC.toLowerCase().replace(/^spell\s*\+?/, '').split('+').map(part => part.trim()).filter(Boolean).forEach(part => {
                        if (/^\d+$/.test(part)) computed += Number(part);
                        else if (part === 'pb' || part === 'proficiency') computed += prof;
                        else if (['str','dex','con','int','wis','cha'].includes(part)) computed += calculateModifier(getStat(part as AbilityName));
                    });
                    if (computed > 0) saveDC = computed;
                }
                const hasSave = Boolean(effect.save || effect.save_ability || effect.save_dc || effect.dc);
                const save = hasSave ? { type: saveAbility, dc: saveDC } : null;
                const rawRange = effect.range ? String(effect.range) : '';
                const actionAttack = {
                    id: `item-action-${item.id}-${index}`,
                    name: effect.name || effect.spell_name || item.name,
                    range: rawRange ? (/\bft\.?|\bfeet\b/i.test(rawRange) ? rawRange : `${rawRange} ft.`) : '-',
                    hit: (() => {
                        const rawAttack = effect.attack_bonus ?? effect.to_hit;
                        if (rawAttack === undefined || rawAttack === null || rawAttack === '') return null;
                        if (String(rawAttack).toLowerCase() === 'spell') return Number(String(spellAttackStr).replace('+', '')) || 0;
                        if (/^[+-]?\d+$/.test(String(rawAttack).trim())) return Number(rawAttack);
                        let computed = 0;
                        String(rawAttack).toLowerCase().split('+').map(part => part.trim()).forEach(part => {
                            if (/^[+-]?\d+$/.test(part)) computed += Number(part);
                            else if (part === 'pb' || part === 'proficiency') computed += prof;
                            else if (['str','dex','con','int','wis','cha'].includes(part)) computed += calculateModifier(getStat(part as AbilityName));
                        });
                        return computed;
                    })(),
                    save,
                    damage: effect.damage || '-',
                    type: effect.damage_type || effect.damageType || 'Other',
                    notes: [item.name],
                    source: { ...effect, itemId: item.id, itemName: item.name, isItemAction: true },
                };
                (actionAttack as any).modifiers = getAttackModifiers(actionAttack);
                attacks.push(actionAttack);
            });
        });

        if (character.activeWildShape?.creature) {
            const featureNames = (character.classFeatures || []).map((feature: any) => String(feature.name || ''));
            const primalRider = featureNames.some(name => /primal strike/i.test(name)) ? (character.level >= 15 ? '2d8' : '1d8') : '';
            const lunarRider = featureNames.some(name => /lunar form/i.test(name)) ? '2d10' : '';
            (character.activeWildShape.creature.actions || []).forEach((action: any, index: number) => {
                if (!action.attack_bonus && !action.damage_dice) return;
                attacks.push({
                    id: `wildshape-attack-${index}`,
                    name: action.name,
                    range: '5 ft.',
                    hit: action.attack_bonus ?? null,
                    damage: action.damage_dice || '-',
                    type: action.damage_type || 'Beast',
                    notes: [action.desc],
                    source: { ...character.activeWildShape.creature, activationType: 'action', name: action.name },
                });
            });
            if (primalRider) {
                attacks.push({
                    id: 'wildshape-primal-strike',
                    name: 'Primal Strike (once per turn)',
                    range: '5 ft.',
                    hit: null,
                    damage: primalRider,
                    type: 'Elemental',
                    notes: ['Add this to one successful beast attack on your turn.'],
                    source: { ...character.activeWildShape.creature, activationType: 'action', name: 'Primal Strike' },
                });
            }
            if (lunarRider) {
                attacks.push({
                    id: 'wildshape-lunar-form',
                    name: 'Lunar Form (once per turn)',
                    range: '5 ft.',
                    hit: null,
                    damage: lunarRider,
                    type: 'Radiant',
                    notes: ['Add this to one successful beast attack on your turn.'],
                    source: { ...character.activeWildShape.creature, activationType: 'action', name: 'Lunar Form' },
                });
            }
        }

        if (character.activeWildShape?.creature) {
            return attacks.filter((attack: any) => {
                if (attack.source?.weapon_category) return false;
                if (attack.source?.school) return canCastSpellInWildShape(character, attack.source);
                return true;
            });
        }
        return attacks;
    };

    const enrichFeature = (f_item: any) => {
        if (/^weapon mastery$/i.test(String(f_item.name || ''))) {
            const desc = Array.isArray(f_item.desc) ? f_item.desc : (f_item.desc ? [f_item.desc] : []);
            return { ...f_item, desc: desc.map((line: string) => String(line).replace(/Simple or Martial Melee weapons/gi, 'Simple or Martial weapons')) };
        }
        if (f_item.index === 'the-fool') {
            const cmClass = getClassWithUiWidget(character, 'activeCards');
            const foolStacks = character.foolStacks || 0;
            const isWorldActive = character.activeCards?.some(c => c.name === 'The World');
            const isLevel20 = (cmClass?.level || 0) >= 20;

            let diceCount = 4 + foolStacks * Math.max(1, intMod);
            if (isWorldActive) diceCount *= 2;

            const damageDice = `${diceCount}d8`;

            return {
                ...f_item,
                damage: damageDice,
                save: { dc: spellSave, type: 'WIS' },
                desc: [
                    "As an action, you can sacrifice an active card to gain a Fool Stack. You can expend all stacks to cast the Fool Spell.",
                    `The spell deals ${damageDice} necrotic damage in a 20-foot radius. For every Fool Stack consumed, the damage increases by 1d8 (or 2d8 at level 20). If 'The World' card is active, the total damage is doubled. Targets that pass a Wisdom Saving Throw take half damage.`
                ]
            };
        }

        const featureName = String(f_item?.name || f_item?.spell_name || 'Feature');
        const isChoice = featureName.includes(': ');
        const baseName = isChoice ? featureName.split(': ')[0] : featureName.replace(/\s*\(.*?\)/, '').trim();
        const selection = isChoice ? featureName.split(': ')[1] : null;

        if (isChoice) {
            for(const c_item of Library.getClasses()) {
                const match_f = c_item.feature_details.find(fd => fd.index === f_item.index || fd.name === baseName);
                if(match_f && match_f.effects) {
                    const choiceEff = match_f.effects.find(e => e.type === 'feature_choice' || e.type === 'proficiency_choice');
                    if (choiceEff && choiceEff.options) {
                        const opt = choiceEff.options.find((o: any) => o.name === selection || o.item?.name === selection);
                        if (opt && opt.desc) return { ...f_item, desc: [opt.desc] };
                    }
                }
            }
        }

        if (f_item.desc && Array.isArray(f_item.desc) && f_item.desc.length > 0 && !isChoice) return f_item;

        let match_f: any = null;
        for(const c_item of Library.getClasses()) {
            match_f = c_item.feature_details.find(fd => fd.index === f_item.index || fd.name === baseName);
            if(match_f) break;
        }

        if (!match_f) {
            for(const s_item of Library.getSubclasses()) {
                match_f = s_item.feature_details.find(fd => fd.index === f_item.index || fd.name === baseName);
                if(match_f) break;
            }
        }

        if (match_f) {
            const result = { ...f_item, desc: match_f.desc, effects: match_f.effects };
            if (match_f.effects) {
                const specificEffect = match_f.effects.find((e: any) => e.name === f_item.name);
                if (specificEffect && (specificEffect.description || specificEffect.desc)) {
                    result.desc = [specificEffect.description || specificEffect.desc];
                }
            }
            return result;
        }

        for(const r_item of Library.getRaces()) {
            const match_r = r_item.traits.find(tr => tr.index === f_item.index || tr.name === f_item.name);
            if(match_r && match_r.desc) return { ...f_item, desc: match_r.desc };
            if(r_item.subraces_details) {
                for(const sub_item of r_item.subraces_details) {
                    const match_st = sub_item.traits.find(tr => tr.index === f_item.index || tr.name === f_item.name);
                    if(match_st && match_st.desc) return { ...f_item, desc: match_st.desc };
                }
            }
        }

        const feat_item = Library.getFeat(f_item.index);
        if(feat_item && feat_item.desc) return { ...f_item, desc: feat_item.desc };

        return f_item;
    };

    const getBonusActions = () => {
         const list: any[] = [];

         // 1. Spells with bonus action casting time
         if (!character.activeWildShape) character.spells.forEach(spell => {
             const castTime = String(spell.casting_time || '').toLowerCase();
             if (castTime.includes('bonus')) {
                 list.push({
                     id: spell.index,
                     name: spell.name,
                     category: 'Bonus Action',
                     desc: `Cast ${spell.name} as a bonus action.`,
                     source: spell
                 });
             } else if (castTime.includes('reaction')) {
                 list.push({
                     id: spell.index,
                     name: spell.name,
                     category: 'Reaction',
                     desc: `Cast ${spell.name} as a reaction.`,
                     source: spell
                 });
             }
         });

         // 2. Class/subclass features from the content documents. No class-name
         // checks: any feature with a bonus_action/action effect, or descriptive
         // text saying "bonus action", is included.
         const featureSources = [
             ...(character.inventory || []).filter((item: any) => item.equipped).flatMap((item: any) =>
                 (item.effects || [])
                     .filter((effect: any) => ['action', 'bonus_action', 'reaction'].includes(effect?.type))
                     .map((effect: any) => ({
                         ...effect,
                         name: effect.name || effect.spell_name || item.name,
                         source: item.name,
                         desc: effect.description || effect.desc || [],
                         itemId: item.id,
                         itemName: item.name,
                         isItemEffect: true,
                         isItemAction: true,
                         effectType: effect.type,
                     }))
             ),
             ...(character.classFeatures || []),
             ...character.classes.flatMap(c => ((c.definition as any).feature_details || [])
                 .filter((feature: any) => (feature.level || 0) <= c.level)
                 .map((feature: any) => ({ ...feature, source: c.definition.name }))),
             ...character.classes.flatMap(c => ((c.subclass as any)?.feature_details || [])
                 .filter((feature: any) => (feature.level || 0) <= c.level)
                 .map((feature: any) => ({ ...feature, source: c.subclass?.name }))),
         ];

         featureSources.forEach(feat => {
             if (feat.isItemEffect) {
                 const effectName = feat.name || feat.spell_name || feat.itemName;
                 if (!effectName || list.some(item => item.name === effectName)) return;
                 list.push({
                     id: `item-effect-${feat.itemId}-${String(effectName).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
                     name: effectName,
                     category: feat.effectType === 'reaction' ? 'Reaction' : feat.effectType === 'action' ? 'Action' : 'Bonus Action',
                     desc: [feat.description || feat.desc || ''],
                     source: feat,
                 });
                 return;
             }
             const enriched = enrichFeature(feat);
             const descStr = Array.isArray(enriched.desc)
                 ? enriched.desc.join(' ').toLowerCase()
                 : (enriched.desc || '').toLowerCase();

             if (!(enriched.effects || []).some((effect: any) => ['action','bonus_action','reaction'].includes(effect.type)) && descStr.includes('bonus action') && !/^(martial arts|monk's focus|eldritch cannon|fortified position|magic item tinker|steel defender|spell-storing item|fisticuffs|one, two, three, floor)$/i.test(String(enriched.name || '')) && !list.some(item => item.name === enriched.name)) {
                 list.push({
                     ...enriched,
                     id: enriched.id || `feature-${enriched.index || enriched.name.toLowerCase().replace(/\s+/g, '-')}`,
                     category: 'Bonus Action'
                 });
             }

             (enriched.effects || []).forEach((eff: any) => {
                 if (!['bonus_action','action','reaction'].includes(eff.type)) return;
                 const effectName = eff.name || eff.spell_name || feat.name; if (!effectName || list.some(item => item.name === effectName)) return;
                 list.push({
                     id: `effect-${String(eff.name || eff.spell_name || 'effect').toLowerCase().replace(/\s+/g, '-')}`,
                     name: effectName,
                     category: eff.type === 'reaction' ? 'Reaction' : eff.type === 'action' ? 'Action' : 'Bonus Action',
                     desc: [eff.description || eff.desc || (Array.isArray(enriched.desc) ? enriched.desc[0] : enriched.desc) || ''],
                     source: { ...enriched, name: effectName, toggle: /dragon wings/i.test(effectName) ? 'dragon-wings' : undefined, desc: [eff.description || eff.desc || (Array.isArray(enriched.desc) ? enriched.desc[0] : enriched.desc) || ''] }
                 });
             });
         });

         // 4. Feats scanning. Prefer the effect's own name so a feat's
         // Bonus Action is not labelled with the feat name (e.g. "Quick Study",
         // not just "Observant").
         character.feats?.forEach(feat => {
            const enriched = enrichFeature(feat);
            const actionEffects = (enriched.effects || []).filter((effect: any) =>
                effect.type === 'bonus_action' || effect.type === 'action' || effect.type === 'reaction'
            );
            if (actionEffects.length > 0) {
                actionEffects.forEach((effect: any) => {
                    const effectName = effect.name || enriched.name;
                    const displayName = /telekinetic shove/i.test(effectName)
                        ? `Telekinetic Shove (STR DC ${8 + prof + intMod})`
                        : effectName;
                    if (list.some(item => item.name === displayName)) return;
                    list.push({
                        id: `feat-effect-${enriched.index || enriched.name}-${effectName}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
                        name: displayName,
                        category: effect.type === 'reaction' ? 'Reaction' : effect.type === 'action' ? 'Action' : 'Bonus Action',
                        desc: [effect.description || effect.desc || (Array.isArray(enriched.desc) ? enriched.desc[0] : enriched.desc) || ''],
                        source: { ...enriched, name: effectName },
                    });
                });
                return;
            }
            const descStr = Array.isArray(enriched.desc)
               ? enriched.desc.join(' ').toLowerCase()
               : (enriched.desc || '').toLowerCase();
            if (descStr.includes('bonus action')) {
                if (!list.some(item => item.name === enriched.name)) {
                    list.push({
                        ...enriched,
                        id: enriched.id || `feat-${enriched.index || enriched.name.toLowerCase().replace(/\s+/g, '-')}`,
                        category: 'Feat'
                    });
                }
            }
        });

         // 5. Custom Actions
        character.customActions?.forEach(action => {
            if (action.activationType === 'bonus') {
                list.push({
                    id: action.id,
                    name: action.name,
                    category: 'Custom',
                    desc: action.description || action.desc || '',
                    source: { ...action, category: 'Custom' }
                });
            }
        });

         const metamagicNames = /^(careful|distant|empowered|extended|heightened|quickened|seeking|subtle|transmuted|twinned) spell$/i;
         const filtered = list.filter((item: any) => item.source?.type !== 'Metamagic' && !metamagicNames.test(String(item.name || '')) && !/^metamagic (?:options|calibration):/i.test(String(item.name || '')) && !/^eldritch invocations:/i.test(String(item.name || '')) && !/channel divinity|abjure foes|devious strikes|dragon wings|^(font of magic|sorcery incarnate|magic item tinker|steel defender|eldritch cannon|fortified position)$/i.test(String(item.name || '')));
         return character.activeWildShape
             ? filtered.filter((item: any) => !item.source?.weapon_category && (!item.source?.school || canCastSpellInWildShape(character, item.source)))
             : filtered;
    };


    const showSpellsTab = (character.classes || []).some((cls: any) => { const profile = getCasterProfileFor(cls); return profile && profile.type !== 'none'; }) || (character.spells || []).length > 0;

    const tabIcons: Record<string, React.ReactNode> = {
        actions: <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5"/><line x1="13" y1="19" x2="19" y2="13"/><line x1="16" y1="16" x2="20" y2="20"/><line x1="19" y1="21" x2="21" y2="19"/></svg>,
        spells: <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/><path d="M20 3v4"/><path d="M22 5h-4"/><path d="M4 17v2"/><path d="M5 18H3"/></svg>,
        inventory: <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/><rect width="20" height="14" x="2" y="6" rx="2"/></svg>,
        features: <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7.21 15 2.66 7.14a2 2 0 0 1 .13-2.2L4.4 2.8A2 2 0 0 1 6 2h12a2 2 0 0 1 1.6.8l1.6 2.14a2 2 0 0 1 .14 2.2L16.79 15"/><circle cx="12" cy="17" r="5"/></svg>,
        rules: <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>,
        log: <svg xmlns="http://www.w3.org/2000/svg" width="18" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20.24 12.24a6 6 0 0 0-8.49-8.49L5 10.5V19h8.5z"/><line x1="16" y1="8" x2="2" y2="22"/></svg>,
        stats: <svg xmlns="http://www.w3.org/2000/svg" width="18" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><line x1="3" x2="21" y1="9" y2="9"/><line x1="9" x2="9" y1="21" y2="9"/></svg>,
        choices: <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/><path d="M9 14h6"/><path d="M9 10h6"/><path d="M9 18h6"/></svg>,
        more: <svg xmlns="http://www.w3.org/2000/svg" width="18" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>
    };

    const maneuverDescriptions = React.useMemo(() => {
        const map = new Map<string, string>();
        character.classes.forEach(cls => {
            [...(cls.subclass?.feature_details || []), ...(cls.definition.feature_details || [])].forEach((feature: any) => {
                (feature.effects || []).forEach((effect: any) => {
                    (effect.options || []).forEach((option: any) => {
                        if (typeof option === 'object' && option?.name && option?.description) map.set(String(option.name).toLowerCase(), option.description);
                    });
                });
            });
        });
        return map;
    }, [character.classes]);

    const getAllFeaturesSorted = () => {
         const list: any[] = [];

        // 1. Gather all unique features from character.classFeatures
        const skipNames = ["Subclass feature", "Subclass Feature", "Divine Domain", "Divine Order", "Subclass choice", "Subclass Selection"];
        const enrichedFeatures = character.classFeatures
            .filter(f => !skipNames.includes(f.name) && !/^Selected:/i.test(String(f.name || '')))
            .map(f => {
                const enriched = enrichFeature(f);
                if (!enriched.type) enriched.type = 'Class';
                return enriched;
            });

        // 2. Add base class features from definitions that should be visible
        character.classes.forEach(cls => {
            const defFeatures = cls.definition.feature_details || [];
            defFeatures.forEach(f => {
                if (f.level <= cls.level) {
                   const isPlaceholder = skipNames.includes(f.name);
                   const hasChoice = isPlaceholder && (
                       (f.name === "Divine Order" && character.classFeatures.some(cf => cf.name.startsWith("Divine Order:"))) ||
                       (isPlaceholder && f.name !== "Divine Order" && cls.subclass)
                   );

                   // Only add if not already present in classFeatures (by name)
                   const isAlreadyEnriched = enrichedFeatures.some(ef => ef.name === f.name || ef.name.startsWith(`${f.name}:`));
                   if (!isAlreadyEnriched) {
                        if (!isPlaceholder || !hasChoice) {
                            list.push({ ...enrichFeature({ ...f, source: cls.definition.name }), type: 'Class', uniqueId: `class-def-${f.index}-${f.level}` });
                        }
                   }
                }
            });

            // 3. Add virtual feature for subclasses
            if (cls.subclass) {
                const categoryName = getSubclassLabel(cls.definition);

                list.push({
                    name: `${categoryName}: ${cls.subclass.name}`,
                    level: (cls.definition as any).subclass_level || 3,
                    source: cls.definition.name,
                    desc: cls.subclass.desc,
                    type: 'Class',
                    uniqueId: `subclass-virtual-${cls.definition.index}`
                });
            }
        });

        // 4. Add the enriched class features (filter out parent features if choice was made)
        const featureNames = enrichedFeatures.map(f => f.name.trim());
        const filteredFeatures = enrichedFeatures.filter(f => {
            const trimmedName = f.name.trim();
            // Case 1: If another feature exists that starts with "f.name: ", this is a parent feature with a choice already made
            if (featureNames.some(name => name.startsWith(`${trimmedName}: `))) return false;

            // Case 2: If this feature name is just "Protector" or "Thaumaturge", but "Divine Order: [Name]" exists, filter out the bare name
            if (featureNames.some(name => name.endsWith(`: ${trimmedName}`))) return false;

            return true;
        });

        filteredFeatures.forEach((feat, idx) => {
            list.push({ ...feat, type: 'Class', uniqueId: `class-feat-${feat.index || idx}-${feat.level}-${idx}` });
        });

        character.feats.forEach((feat, idx) => list.push({ ...enrichFeature(feat), type: 'Feat', source: 'Feat', level: '-', uniqueId: `feat-${feat.index}-${idx}` }));
        character.race?.traits.filter((trait: any) => !/ability score increase/i.test(trait.name || '')).forEach((trait, idx) => list.push({ ...enrichFeature(trait), type: 'Race', source: character.race?.name, level: '-', uniqueId: `race-${trait.index}-${idx}` }));
        character.subrace?.traits.filter((trait: any) => !/ability score increase/i.test(trait.name || '')).forEach((trait, idx) => list.push({ ...enrichFeature(trait), type: 'Race', source: character.subrace?.name, level: '-', uniqueId: `subrace-${trait.index}-${idx}` }));

        character.choices.filter((choice: any) => choice.type === 'feature_choice' && Array.isArray(choice.value) && choice.value.length > 0).forEach((choice: any, idx: number) => {
            list.push({
                name: choice.label || 'Feature Choice',
                desc: [`Selected: ${choice.value.join(', ')}`, ...choice.value.map((name: string) => maneuverDescriptions.get(String(name).toLowerCase()) || MANEUVER_DESCRIPTIONS[name] ? `${name}: ${maneuverDescriptions.get(String(name).toLowerCase()) || MANEUVER_DESCRIPTIONS[name]}` : name)],
                type: 'Class',
                source: choice.source || 'Class',
                level: choice.level || '-',
                uniqueId: `choice-feature-${idx}`,
            });
        });

        const deduped: any[] = [];
        const seenFeatureKeys = new Set<string>();
        list.forEach(feature => {
            const key = String(feature.name).trim().toLowerCase();
            if (seenFeatureKeys.has(key)) return;
            seenFeatureKeys.add(key);
            deduped.push(feature);
        });
        return deduped.sort((a,b) => {
             if (a.type !== b.type) return a.type.localeCompare(b.type);
             const la = parseInt(a.level) || 0;
             const lb = parseInt(b.level) || 0;
             return la - lb || a.name.localeCompare(b.name);
        });
    };

    const cmClass = getClassWithUiWidget(character, 'activeCards');
    const cmLevel = cmClass ? cmClass.level : 0;

    return (
        <div className="isolate flex flex-col h-screen text-gray-200 overflow-hidden font-scalable relative" style={{ '--sheet-scale': character.fontScale || 1.0, backgroundColor: character.backgroundColor || '#151515' } as any}>
            {saving && <div className="fixed top-2 left-1/2 transform -translate-x-1/2 z-[1000] bg-black/80 text-dnd-gold px-4 py-1 rounded-full text-xs font-bold uppercase tracking-widest border border-dnd-gold shadow-lg animate-pulse">Saving...</div>}
            {character.backgroundImageUrl && <div className="pointer-events-none fixed inset-0 z-0" style={{ backgroundImage: `url('${character.backgroundImageUrl}')`, backgroundSize: 'cover', backgroundPosition: 'center' }}/>}

            <DiceRoller3D request={current3DRequest} onComplete={handle3DRollComplete} onError={handle3DRollError} />
            {rollMenu && <RollContextMenu x={rollMenu.x} y={rollMenu.y} onClose={() => setRollMenu(null)} onOptionSelect={handleContextMenuRoll} />}
            <RollHistory history={rollHistory} onClear={() => setRollHistory([])} campaignId={character.campaign_id} characterName={character.name} />
            <DiceTray logs={logs} onRoll={(f) => roll(f, 'Manual')} />

            <DiceCustomizerModal
                isOpen={showDiceCustomizerModal}
                onClose={() => setShowDiceCustomizerModal(false)}
                character={character}
                onUpdate={(updates) => setCharacter(prev => ({ ...prev, ...updates }))}
            />
            <ManageCharacterModal
                isOpen={showManageCharacterModal}
                character={character}
                onClose={() => setShowManageCharacterModal(false)}
                onUpdate={(updates) => setCharacter(prev => ({...prev, ...updates}))}
                onLevelUp={performLevelUp}
                onOpenDiceCustomizer={() => setShowDiceCustomizerModal(true)}
            />
            <HealthManagerModal
                isOpen={showHealthManager}
                character={character}
                onClose={() => setShowHealthManager(false)}
                onUpdate={(updates) => setCharacter(prev => ({ ...prev, ...updates }))}
                onTakeDamage={handleDamageTrigger}
                onRoll={roll}
            />
            <ConcentrationCheckModal
                isOpen={!!concentrationCheck}
                dc={concentrationCheck?.dc || 10}
                spellName={concentrationCheck?.spellName || ''}
                conSaveModifier={conSaveBonus + globalSaveBonus}
                onSuccess={() => {
                    setConcentrationCheck(null);
                }}
                onFail={() => {
                    setCharacter(prev => ({ ...prev, activeConcentration: null }));
                    setConcentrationCheck(null);
                }}
                onRoll={(formula, label, callback) => {
                    roll(formula, label, undefined, callback);
                }}
            />
            {showLongRestConfirm && (
                <div className="fixed inset-0 z-[500] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowLongRestConfirm(false)}>
                    <div className="w-full max-w-md bg-[#1b1c20] border border-gray-700 rounded-xl p-6 space-y-4" onClick={e => e.stopPropagation()}>
                        <h2 className="text-xl font-serif text-dnd-gold">Take a Long Rest?</h2>
                        <p className="text-xs text-gray-400 leading-relaxed">Restore all HP, spell slots, Hit Dice recovery, class resources, item charges and the Steel Defender. Transmute and other long-rest uses reset, and exhaustion decreases by 1.</p>
                        <div className="flex justify-end gap-2">
                            <button onClick={() => setShowLongRestConfirm(false)} className="px-4 py-2 text-[10px] font-bold uppercase border border-gray-600 text-gray-400 rounded">Cancel</button>
                            <button onClick={() => { setShowLongRestConfirm(false); performRest('long'); }} className="px-4 py-2 text-[10px] font-black uppercase bg-dnd-gold text-black rounded">Long Rest</button>
                        </div>
                    </div>
                </div>
            )}
            <ShortRestModal isOpen={showShortRestModal} character={character} onUpdate={(updates) => setCharacter(prev => ({...prev, ...updates}))} onClose={() => setShowShortRestModal(false)} onRoll={roll} />
            <CustomActionModal
                isOpen={showCustomActionModal}
                onClose={() => setShowCustomActionModal(false)}
                onSave={(action) => setCharacter(prev => {
                    const newState = { ...prev, customActions: [...(prev.customActions || []), action] };
                    if (action.maxUses) {
                        newState.featureUsage = {
                            ...newState.featureUsage,
                            [action.name]: { max: action.maxUses, current: action.maxUses, reset: action.reset || 'long' }
                        };
                    }
                    return newState;
                })}
            />
            <ItemSearchModal
                isOpen={showItemSearchModal}
                onClose={() => { setShowItemSearchModal(false); setDuplicateItem(null); }}
                items={allEquipment}
                onSelectItem={handleAddItem}
                initialMode={itemSearchMode}
                initialItem={duplicateItem}
                currentUser={character?.user_id ? { id: character.user_id } : undefined}
                onDuplicateToHomebrew={(item) => handleDuplicateToHomebrew('item', item)}
            />
            {customizingItem && (
                <ItemCustomizationModal
                    item={customizingItem}
                    allItems={allEquipment}
                    onClose={() => setCustomizingItem(null)}
                    onConfirm={addItemNow}
                />
            )}
            {instanceCustomizingItem && (
                <ItemCustomizeModal
                    item={instanceCustomizingItem}
                    allItems={allEquipment}
                    onClose={() => setInstanceCustomizingItem(null)}
                    onSave={async (overrides) => {
                        const original = await fetchEquipmentDetail(instanceCustomizingItem.index, currentUser?.id)
                            || allEquipment.find(entry => entry.index === instanceCustomizingItem.index);
                        const lookup = new Map(allEquipment.map(entry => [String(entry.index).toLowerCase(), entry]));
                        const merged = mergeInventoryItem(original, { ...instanceCustomizingItem, overrides, customized: true }, lookup);
                        setCharacter(prev => ({ ...prev, inventory: prev.inventory.map(entry => entry.id === instanceCustomizingItem.id ? merged : entry) }));
                        setInstanceCustomizingItem(null);
                    }}
                    onReset={async () => {
                        const original = await fetchEquipmentDetail(instanceCustomizingItem.index, currentUser?.id)
                            || allEquipment.find(entry => entry.index === instanceCustomizingItem.index);
                        if (!original) return;
                        setCharacter(prev => ({ ...prev, inventory: prev.inventory.map(entry => entry.id === instanceCustomizingItem.id ? {
                            ...original, id: entry.id, quantity: entry.quantity, equipped: entry.equipped, attuned: entry.attuned,
                            overrides: undefined, customized: false, customNotes: undefined,
                        } : entry) }));
                        setInstanceCustomizingItem(null);
                    }}
                    onSaveHomebrew={async (name, isPublic) => {
                        const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
                        const { saveHomebrew } = await import('../../services/supabase');
                        await saveHomebrew('custom_equipment', currentUser?.id, {
                            ...instanceCustomizingItem,
                            index: `${slug}-${Date.now()}`,
                            name,
                            is_magic: true,
                            is_public: isPublic,
                            is_homebrew: true,
                        }, isPublic);
                        alert('Saved to the Forge. The sheet item is unchanged.');
                    }}
                />
            )}
            <LayoutManagerModal
                isOpen={showLayoutManager}
                onClose={() => setShowLayoutManager(false)}
                layout={layout}
                onSave={(newLayout) => {
                    const seen = new Set<string>();
                    const cleanLayout = {
                        left: (newLayout.left || []).filter(w => { if (seen.has(w)) return false; seen.add(w); return true; }),
                        right: (newLayout.right || []).filter(w => { if (seen.has(w)) return false; seen.add(w); return true; }),
                        mobile: Array.from(new Set(newLayout.mobile || []))
                    };
                    setLayout(cleanLayout);
                    setCharacter(prev => ({ ...prev, layout: cleanLayout }));
                }}
                character={character}
            />
            <CustomSpellModal
                isOpen={showCustomSpellModal}
                onClose={() => { setShowCustomSpellModal(false); setDuplicateSpell(null); }}
                onSave={(spell) => setCharacter(prev => ({...prev, spells: [...prev.spells, spell]}))}
                currentUser={character?.user_id ? { id: character.user_id } : undefined}
                initialSpell={duplicateSpell}
            />
            <CreatureStatBlockModal creature={viewingFamiliar} onClose={() => setViewingFamiliar(null)} variant="familiar" />
            <CreatureStatBlockModal creature={viewingWildShape} onClose={() => setViewingWildShape(null)} variant={creatureModalMode === 'polymorph' ? 'polymorph' : 'wildshape'} />
            <CompanionStatBlockModal companion={viewingCompanion} onClose={() => setViewingCompanion(null)} />
            <EldritchCannonModal isOpen={showEldritchCannonModal} onClose={() => setShowEldritchCannonModal(false)} character={character} onSummon={handleSummonCannon} />
            <SteelDefenderModal isOpen={showSteelDefenderModal} onClose={() => setShowSteelDefenderModal(false)} character={character} onSummon={handleSummonDefender} />
            {showDrawDialog && (() => {
                const cm = (character.classes || []).find((cls: any) => cls.definition?.index === 'card-master');
                const level = Number(cm?.level || 1);
                const table = ((cm?.definition as any)?.options?.pickACardTable || []).filter((card: any) => card.name !== 'The World');
                const count = level >= 20 ? 3 : level >= 14 ? 2 : 1;
                const guided = character.featureUsage?.['Guided Pull'];
                return (
                    <div className="fixed inset-0 z-[210] flex items-center justify-center bg-black/80 p-4">
                        <div className="w-full max-w-md rounded-xl border border-dnd-gold/50 bg-[#1b1c20] p-4 space-y-3">
                            <div className="flex justify-between items-center"><h3 className="text-dnd-gold font-black uppercase text-sm">Pick a Card</h3><button onClick={() => { setShowDrawDialog(false); setDrawGuided(false); setGuidedRolls([]); }} className="text-gray-500 text-xl">&times;</button></div>
                            <p className="text-[10px] text-gray-400">Draws {drawMode === 'choose' || drawOne ? 1 : count} card{(drawMode === 'choose' || drawOne || count === 1) ? '' : 's'}. Random draws are free; choosing costs 1 Choice Point. The World costs 3.</p>
                            <div className="grid grid-cols-2 gap-2">
                                <button onClick={() => { setDrawMode('random'); setCardPickChoice(''); }} className={`py-1.5 rounded border text-[10px] font-black uppercase ${drawMode === 'random' ? 'bg-dnd-gold text-black border-dnd-gold' : 'bg-gray-800 text-gray-300 border-gray-700'}`}>Random (Free)</button>
                                <button onClick={() => setDrawMode('choose')} className={`py-1.5 rounded border text-[10px] font-black uppercase ${drawMode === 'choose' ? 'bg-dnd-gold text-black border-dnd-gold' : 'bg-gray-800 text-gray-300 border-gray-700'}`}>Choose (1 CP)</button>
                            </div>
                            {drawMode === 'choose' && (
                                <select value={cardPickChoice} onChange={e => setCardPickChoice(e.target.value)} className="w-full bg-black/40 border border-gray-700 rounded px-2 py-1.5 text-[10px] text-gray-200">
                                    <option value="">Choose a card…</option>
                                    {table.map((card: any) => <option key={card.roll} value={card.name}>{card.roll}. {card.name}</option>)}
                                    {level >= 10 && <option value="The World">21. The World (3 CP)</option>}
                                </select>
                            )}
                            {drawMode === 'random' && level >= 14 && (
                                <div className="space-y-1">
                                    <label className="flex items-center gap-2 text-[10px] text-gray-300"><input type="checkbox" checked={drawGuided} onChange={e => { const on = e.target.checked; setDrawGuided(on); setGuidedRolls(on ? Array.from({ length: drawOne ? 1 : count }, () => ({ a: 1 + Math.floor(Math.random() * 20), b: 1 + Math.floor(Math.random() * 20), keep: 0 })) : []); }} disabled={!guided || Number(guided.current) <= 0} /> Guided Pull ({guided ? `${guided.current}/${guided.max}` : '0'}) — roll twice, keep either.</label>
                                    {drawGuided && guidedRolls.map((roll, index) => (
                                        <div key={index} className="flex items-center gap-2 text-[9px] text-gray-300">
                                            <span>Card {index + 1}:</span>
                                            <button onClick={() => setGuidedRolls(prev => prev.map((r, i) => i === index ? { ...r, keep: r.a } : r))} className={`px-2 py-0.5 rounded border ${roll.keep === roll.a ? 'bg-dnd-gold text-black border-dnd-gold' : 'bg-gray-800 border-gray-700'}`}>{roll.a}</button>
                                            <button onClick={() => setGuidedRolls(prev => prev.map((r, i) => i === index ? { ...r, keep: r.b } : r))} className={`px-2 py-0.5 rounded border ${roll.keep === roll.b ? 'bg-dnd-gold text-black border-dnd-gold' : 'bg-gray-800 border-gray-700'}`}>{roll.b}</button>
                                        </div>
                                    ))}
                                </div>
                            )}
                            {/support cards/i.test(String(cm?.subclass?.name || '')) && level >= 12 && (
                                <label className="flex items-center gap-2 text-[10px] text-gray-300"><input type="checkbox" checked={drawGiveAlly} onChange={e => setDrawGiveAlly(e.target.checked)} /> Give the drawn card to an ally</label>
                            )}
                            <button disabled={drawMode === 'choose' && !cardPickChoice} onClick={() => { const name = drawMode === 'choose' ? cardPickChoice : undefined; const useGuided = drawMode === 'random' && drawGuided; setShowDrawDialog(false); setCardPickChoice(''); setDrawGuided(false); const give = drawGiveAlly; const one = drawOne; setDrawGiveAlly(false); setDrawOne(false); const data = guidedRolls.map(r => ({ ...r, keep: r.keep || r.a })); setGuidedRolls([]); handlePickACard(false, name, 1, 1, useGuided, give, drawOne, data); }} className="w-full py-2 rounded bg-dnd-gold text-black text-[10px] font-black uppercase disabled:opacity-40">Confirm Draw</button>
                        </div>
                    </div>
                );
            })()}
            <CardOptionsModal isOpen={showCardOptionsModal} onClose={() => setShowCardOptionsModal(false)} isWorldUnlocked={cmLevel >= 10} cards={character.classes.map(c => (c.definition as any).options?.pickACardTable).find((table: any) => Array.isArray(table) && table.length > 0) || []} />

            <HomebrewManagerModal
                isOpen={showHomebrewModal}
                onClose={() => {
                    setShowHomebrewModal(false);
                    setHomebrewInitialData(null);
                    fetchEquipment(currentUser?.id).then(items => {
                        setAllEquipment(items);
                        const byIndex = new Map(items.map(item => [String(item.index).toLowerCase(), item]));
                        setCharacter(prev => ({
                            ...prev,
                            inventory: prev.inventory.map((item: any) => mergeInventoryItem(byIndex.get(String(item.index || '').toLowerCase()), item, byIndex)),
                        }));
                    });
                }}
                currentUser={{ id: character.user_id || 'anonymous' }}
                initialTab={homebrewInitialTab}
                initialData={homebrewInitialData}
            />

            <div className="lg:hidden fixed top-0 left-0 right-0 z-50 bg-[#121316] border-b border-[#3e4149] shadow-lg pt-safe">
                <div className="h-[56px] px-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="w-9 h-9 bg-cover bg-center rounded-full border border-dnd-gold shrink-0" style={{backgroundImage: `url('${character.avatarUrl || 'https://www.dndbeyond.com/content/skins/waterdeep/images/character-placeholder.jpg'}')`}}/>
                        <div className="min-w-0">
                            <div className="text-sm font-bold text-white truncate leading-tight">{character.name}</div>
                            <div className="text-[9px] text-gray-400 truncate leading-tight">{character.race?.name} | {character.classes.map(c => `${c.definition.name} ${c.level}`).join(' / ')}</div>
                        </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                        <button
                            onClick={() => setShowHealthManager(true)}
                            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-gray-700 bg-black/40 active:scale-95 transition-transform"
                            title="Manage Health"
                        >
                            <Heart size={12} className="text-red-400 shrink-0" />
                            <span className={`text-xs font-bold leading-none ${character.currentHp < character.maxHp/2 ? 'text-red-400' : 'text-green-400'}`}>{character.currentHp}</span>
                            <span className="text-[9px] text-gray-500 leading-none">/{character.maxHp}</span>
                        </button>
                        <div className="flex flex-col items-center px-2 py-1 rounded-lg border border-gray-700 bg-black/40">
                            <span className="text-[7px] uppercase text-gray-500 font-bold leading-none">AC</span>
                            <span className="text-xs font-bold text-white leading-tight">{acValue}</span>
                        </div>
                        <button onClick={() => setShowManageCharacterModal(true)} className="p-2 rounded-lg border border-gray-700 bg-black/40 text-gray-300 active:scale-95 transition-transform" aria-label="Manage Character">
                            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/></svg>
                        </button>
                    </div>
                </div>
            </div>

            <header className="hidden lg:block shrink-0 z-[100] shadow-xl relative">
                <div className="bg-[#121316]/95 border-b border-[#3e4149] relative z-40">
                     <div className="max-w-[1400px] mx-auto px-4 py-4 flex flex-col lg:flex-row justify-between items-center gap-4 relative z-50">
                        <div className="flex items-center gap-6 w-full lg:w-auto">
                            <div className={`w-20 h-20 bg-cover bg-center rounded-full border-2 shadow-[0_0_15px_rgba(201,173,106,0.3)] shrink-0 border-dnd-gold`} style={{backgroundImage: `url('${character.avatarUrl || 'https://www.dndbeyond.com/content/skins/waterdeep/images/character-placeholder.jpg'}')`}}>
                                {!character.avatarUrl && <div className="w-full h-full flex items-center justify-center bg-black/50 text-3xl font-serif text-dnd-gold rounded-full">{character.name.charAt(0)}</div>}
                            </div>
                            <div>
                                <div className="flex items-center gap-3"><h1 className="text-3xl font-bold text-white font-serif tracking-tight leading-none truncate max-w-[200px] sm:max-w-md">{character.name}</h1><div className="flex gap-2"><button onClick={() => setShowManageCharacterModal(true)} className="text-[10px] font-bold uppercase border border-gray-600 bg-black/40 text-gray-400 hover:text-white hover:border-dnd-gold px-2 py-0.5 rounded transition-colors relative">Manage{hasPendingChoices && <span className="absolute -top-1 -right-1 w-2 h-2 bg-dnd-red rounded-full animate-pulse" />}</button><button onClick={() => setShowLayoutManager(true)} className="text-[10px] font-bold uppercase border border-gray-600 bg-black/40 text-gray-400 hover:text-white hover:border-dnd-gold px-2 py-0.5 rounded transition-colors">Layout</button><button onClick={onOpenVault} className="text-[10px] font-bold uppercase border border-gray-600 bg-black/40 text-gray-400 hover:text-dnd-gold hover:border-dnd-gold px-2 py-0.5 rounded transition-colors flex items-center gap-1">Vault</button></div></div>
                                <div className="flex items-center gap-3 mt-1">
                                    <div className="text-sm text-gray-400 font-medium uppercase tracking-wide">
                                        {`${character.race?.name} | ${character.classes.map(c => `${c.definition.name} ${c.level}`).join(' / ')}`}
                                    </div>

                                    <div className="flex items-center gap-2">
                                        {character.activeRite && (
                                            <div className="flex items-center gap-2 bg-red-900/30 border border-red-800 rounded px-2 py-0.5 text-[10px] font-bold text-red-300 uppercase">Rite: {character.activeRite.name} ({character.activeRite.damageType})</div>
                                        )}
                                        {character.hybridForm && (
                                            <div className="flex items-center gap-2 bg-orange-900/30 border border-orange-800 rounded px-2 py-0.5 text-[10px] font-bold text-orange-300 uppercase">Hybrid Form</div>
                                        )}
                                        {character.brandTarget && (
                                            <div className="flex items-center gap-2 bg-purple-900/30 border border-purple-800 rounded px-2 py-0.5 text-[10px] font-bold text-purple-300 uppercase">Branded: {character.brandTarget}</div>
                                        )}
                                        {character.aetherWalkActive && (
                                            <div className="flex items-center gap-2 bg-blue-900/30 border border-blue-800 rounded px-2 py-0.5 text-[10px] font-bold text-blue-300 uppercase">Aether Walk</div>
                                        )}
                                        {(character.classes || []).some((cls: any) => cls.definition?.index === 'blood-hunter') && (() => {
                                            const bh = (character.classes || []).find((cls: any) => cls.definition?.index === 'blood-hunter');
                                            const row = (bh?.definition as any)?.level_table?.find((entry: any) => entry.level === bh.level);
                                            const die = row?.class_specific?.hemocraft_die || '1d4';
                                            return <div className="flex items-center gap-2 bg-red-900/30 border border-red-800 rounded px-2 py-0.5 text-[10px] font-bold text-red-300 uppercase">Hemocraft {die} · DC {8 + prof + intMod}</div>;
                                        })()}
                                        {(character.activeCards || []).length > 0 && (
                                            <div className="flex items-center gap-2 bg-dnd-gold/20 border border-dnd-gold/50 rounded px-2 py-0.5 text-[10px] font-bold text-dnd-gold uppercase">Cards: {(character.activeCards || []).length}{character.activeCards?.some((card: any) => card.name === 'The World') ? ' · The World' : ''}</div>
                                        )}
                                        {(character.activeMutagens || []).map((mutagen: string) => (
                                            <div key={mutagen} className="flex items-center gap-2 bg-lime-900/30 border border-lime-800 rounded px-2 py-0.5 text-[10px] font-bold text-lime-300 uppercase">Mutagen: {mutagen}</div>
                                        ))}
                                        {character.activeConditions?.['dig-deep'] && (
                                            <div className="flex items-center gap-2 bg-emerald-900/30 border border-emerald-800 rounded px-2 py-0.5 text-[10px] font-bold text-emerald-300 uppercase">Dig Deep Active</div>
                                        )}
                                        {character.activeConditions?.['arena-persona'] && (
                                            <div className="flex items-center gap-2 bg-fuchsia-900/30 border border-fuchsia-800 rounded px-2 py-0.5 text-[10px] font-bold text-fuchsia-300 uppercase">Persona Active</div>
                                        )}
                                        {character.activeConditions?.['dread-hand'] && (
                                            <div className="flex items-center gap-2 bg-purple-900/30 border border-purple-800 rounded px-2 py-0.5 text-[10px] font-bold text-purple-300 uppercase">Dread Hand Active</div>
                                        )}
                                        {character.activeConditions?.['scrap-like-a-sleuth'] && (
                                            <div className="flex items-center gap-2 bg-blue-900/30 border border-blue-800 rounded px-2 py-0.5 text-[10px] font-bold text-blue-300 uppercase">Scrap Like a Sleuth Active</div>
                                        )}
                                        {character.activeConditions?.haymaker && (
                                            <div className="flex items-center gap-2 bg-orange-900/30 border border-orange-800 rounded px-2 py-0.5 text-[10px] font-bold text-orange-300 uppercase">
                                                Haymaker Active
                                            </div>
                                        )}
                                        {character.exhaustion > 0 && (
                                            <div className="flex items-center gap-2 bg-red-900/30 border border-red-800 rounded px-2 py-0.5 text-[10px] font-bold text-red-300 uppercase">
                                                Exhaustion {character.exhaustion}
                                            </div>
                                        )}
                                        {character.activeConcentration && (
                                            <div className="flex items-center gap-2 bg-blue-900/40 border border-blue-500 rounded px-2 py-0.5 text-[10px] font-bold text-blue-100 uppercase animate-in fade-in duration-500">
                                                <span className="animate-pulse text-blue-400">●</span>
                                                Concentrating: {character.activeConcentration.name}
                                                <button onClick={() => setCharacter(p => ({ ...p, activeConcentration: null }))} className="ml-1 text-blue-400 hover:text-white transition-colors" title="Break Concentration">&times;</button>
                                            </div>
                                        )}

                                        {(character.customTrackers || []).map(tracker => {
                                            const colorCfg = TRACKER_COLORS.find(c => c.id === tracker.color) || TRACKER_COLORS[0];
                                            return (
                                                <div key={tracker.id} className={`flex items-center gap-2 ${colorCfg.bg} border ${colorCfg.border} rounded px-2 py-0.5 text-[10px] font-bold ${colorCfg.text} uppercase animate-in fade-in duration-500 group/header-tracker`}>
                                                    <span className={`animate-pulse ${colorCfg.dot}`}>●</span>
                                                    <span>{tracker.name}{tracker.value ? `: ${tracker.value}` : ''}</span>
                                                    <button
                                                        onClick={() => setCharacter(prev => ({ ...prev, customTrackers: (prev.customTrackers || []).filter(t => t.id !== tracker.id) }))}
                                                        className={`ml-1 ${colorCfg.dot} hover:text-red-400 transition-colors`}
                                                        title="Remove Tracker"
                                                    >
                                                        &times;
                                                    </button>
                                                </div>
                                            );
                                        })}

                                        <button
                                            onClick={() => setShowAddTracker(!showAddTracker)}
                                            className={`w-5 h-5 flex items-center justify-center rounded border transition-all ${showAddTracker ? 'bg-dnd-gold border-dnd-gold text-black' : 'bg-black/40 border-gray-600 text-gray-400 hover:text-white hover:border-gray-400'}`}
                                            title="Add Tracker"
                                        >
                                            <Plus size={12} />
                                        </button>
                                    </div>
                                </div>

                                {showAddTracker && (
                                    <div ref={trackerPopupRef} className="absolute top-full left-0 mt-2 z-[200] bg-[#1b1c20] border border-gray-700 rounded-xl p-3 shadow-2xl w-64 animate-in zoom-in-95 duration-200">
                                        <div className="space-y-3">
                                            <div className="text-[10px] font-black text-dnd-gold uppercase tracking-widest mb-1">New Tracker</div>
                                            <input
                                                type="text"
                                                placeholder="Name (e.g. Rage)"
                                                className="w-full bg-black/40 border border-gray-700 rounded-lg px-3 py-2 text-xs text-white focus:border-dnd-gold outline-none"
                                                value={newTrackerName}
                                                onChange={(e) => setNewTrackerName(e.target.value)}
                                                autoFocus
                                            />
                                            <input
                                                type="text"
                                                placeholder="Value (optional)"
                                                className="w-full bg-black/40 border border-gray-700 rounded-lg px-3 py-2 text-xs text-white focus:border-dnd-gold outline-none"
                                                value={newTrackerValue}
                                                onChange={(e) => setNewTrackerValue(e.target.value)}
                                            />

                                            <div className="space-y-2">
                                                <div className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Color</div>
                                                <div className="flex gap-2">
                                                    {TRACKER_COLORS.map(color => (
                                                        <button
                                                            key={color.id}
                                                            onClick={() => setNewTrackerColor(color.id)}
                                                            className={`w-6 h-6 rounded-full border-2 transition-all ${color.bg} ${color.border} ${newTrackerColor === color.id ? 'scale-110 ring-2 ring-dnd-gold ring-offset-2 ring-offset-[#1b1c20]' : 'opacity-60 hover:opacity-100'}`}
                                                            title={color.id.charAt(0).toUpperCase() + color.id.slice(1)}
                                                        />
                                                    ))}
                                                </div>
                                            </div>

                                            <div className="flex gap-2 pt-1">
                                                <button
                                                    onClick={() => {
                                                        if (!newTrackerName.trim()) return;
                                                        const newTracker = {
                                                            id: Date.now().toString(),
                                                            name: newTrackerName,
                                                            value: newTrackerValue,
                                                            color: newTrackerColor
                                                        };
                                                        setCharacter(prev => ({ ...prev, customTrackers: [...(prev.customTrackers || []), newTracker] }));
                                                        setNewTrackerName('');
                                                        setNewTrackerValue('');
                                                        setNewTrackerColor('gray');
                                                        setShowAddTracker(false);
                                                    }}
                                                    className="flex-1 bg-dnd-gold text-black text-[10px] font-bold uppercase py-2 rounded-lg hover:bg-white transition-colors"
                                                >
                                                    Add Tracker
                                                </button>
                                                <button onClick={() => setShowAddTracker(false)} className="px-3 bg-gray-800 text-gray-400 text-[10px] font-bold uppercase py-2 rounded-lg hover:text-white transition-colors">Cancel</button>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                        <div className="flex gap-4 w-full lg:w-auto overflow-x-auto pb-1"><button onClick={() => handleRest('short')} className="flex items-center gap-2 px-4 py-2 bg-[#1b1c20]/80 border border-gray-600 hover:border-dnd-gold text-gray-300 hover:text-white rounded transition-colors group shrink-0"><div className="text-left"><div className="text-[10px] font-bold uppercase leading-none">Short</div><div className="text-xs font-bold uppercase leading-none">Rest</div></div></button><button onClick={() => handleRest('long')} className="flex items-center gap-2 px-4 py-2 bg-[#1b1c20]/80 border border-gray-600 hover:border-dnd-gold text-gray-300 hover:text-white rounded transition-colors group shrink-0"><div className="text-left"><div className="text-[10px] font-bold uppercase leading-none">Long</div><div className="text-xs font-bold uppercase leading-none">Rest</div></div></button></div>
                     </div>
                </div>
                <div className="bg-[#121316]/95 border-b border-[#3e4149]/40 py-3 overflow-x-auto custom-scrollbar relative z-10">
                    <div className="max-w-[1400px] mx-auto px-4 flex justify-between items-center min-w-max">
                        <div className="flex gap-3">{ABILITY_NAMES.map(stat => (<HeaderStatBox key={stat} label={stat} value={getStat(stat)} modifier={calculateModifier(getStat(stat))} onRoll={roll} onContextMenu={triggerRollMenu} />))}</div>
                        <div className="flex gap-3 border-l border-gray-700/50 pl-4 lg:pl-8">
                             <SquareStatBox
                                label="Armor"
                                subLabel="Class"
                                value={`${acValue}`}
                                shape="shield"
                                tooltipPosition="bottom"
                                tooltip={
                                    <div className="space-y-1">
                                        {acBreakdown.map((entry, i) => (
                                            <div key={i} className="flex justify-between text-[10px]">
                                                <span className="text-gray-400">{entry.label}</span>
                                                <span className="text-white font-mono">{formatModifier(entry.value)}</span>
                                            </div>
                                        ))}
                                        <div className="border-t border-gray-700 mt-1 pt-1 flex justify-between text-[10px] font-bold">
                                            <span className="text-dnd-gold">Total</span>
                                            <span className="text-white">{acValue}</span>
                                        </div>
                                    </div>
                                }
                             />
                             {(() => {
                                const hasJackOfAllTrades = (character.classFeatures || []).some((feature: any) => /jack of all trades/i.test(feature.name || ''))
                                    || character.classes.some(cls => (cls.definition.feature_details || []).some((feature: any) => feature.level <= cls.level && /jack of all trades/i.test(feature.name || '')));
                                const totalInitMod = dexMod + extraInitiative + (hasJackOfAllTrades ? Math.floor(prof / 2) : 0);
                                return (
                                 <div
                                    onClick={() => roll(initAdv ? `2d20kh1${formatModifier(totalInitMod)}` : `1d20${formatModifier(totalInitMod)}`, "Initiative Roll")}
                                    onContextMenu={(e) => triggerRollMenu(e, initAdv ? `2d20kh1${formatModifier(totalInitMod)}` : `1d20${formatModifier(totalInitMod)}`, "Initiative Roll")}
                                    className="flex flex-col items-center justify-between w-16 h-16 lg:w-20 lg:h-20 border border-gray-600 rounded bg-[#1b1c20]/80 cursor-pointer hover:border-dnd-gold group transition-colors relative pt-3 pb-2 px-1"
                                 >
                                    {initAdv && <span className="absolute top-1 right-1 text-[7px] bg-gray-800/60 text-gray-500 px-0.5 rounded border border-gray-700/50">ADV</span>}
                                    <div className="flex-1 flex items-center justify-center w-full">
                                        <div className="text-xl font-bold text-white group-hover:text-dnd-gold leading-none">{formatModifier(totalInitMod)}</div>
                                    </div>
                                    <div className="text-[9px] font-bold text-gray-500 uppercase text-center leading-tight group-hover:text-dnd-gold">Initiative<br/>Roll</div>
                                 </div>
                                );
                             })()}
                             <SquareStatBox label="Proficiency" subLabel="Bonus" value={`+${prof}`} alignHeader />
                             <SquareStatBox
                                label="Walking"
                                subLabel="Speed"
                                value={`${speed} ft.`}
                                alignHeader
                                tooltipPosition="bottom"
                                tooltip={
                                    <div className="space-y-1">
                                        {speedBreakdown.map((entry, i) => (
                                            <div key={i} className="flex justify-between text-[10px]">
                                                <span className="text-gray-400">{entry.label}</span>
                                                <span className="text-white font-mono">{entry.value}</span>
                                            </div>
                                        ))}
                                        <div className="border-t border-gray-700 mt-1 pt-1 flex justify-between text-[10px] font-bold">
                                            <span className="text-dnd-gold">Total</span>
                                            <span className="text-white">{speed} ft.</span>
                                        </div>
                                    </div>
                                }
                             />
                             {specialSpeeds.map((sp, idx) => (
                                 <SquareStatBox
                                     key={idx}
                                     label={sp.type}
                                     subLabel="Speed"
                                     value={`${sp.speed} ft.`}
                                     tooltipPosition="bottom"
                                     tooltip={
                                         <div className="text-[10px]">
                                             <span className="text-gray-400">Source: </span>
                                             <span className="text-white font-mono">{sp.source}</span>
                                         </div>
                                     }
                                 />
                             ))}
                             <div
                                 onClick={() => setCharacter(p => ({...p, inspiration: !p.inspiration}))}
                                 title={character.inspiration ? "Heroic Inspiration Active (Click to toggle)" : "Click to toggle Heroic Inspiration"}
                                 className="flex flex-col items-center justify-between w-16 h-16 lg:w-20 lg:h-20 p-1.5 lg:p-2 border rounded cursor-pointer transition-all duration-200 select-none group bg-[#1b1c20]/80 border-gray-600 hover:border-dnd-gold/70 hover:bg-[#1f2025]"
                             >
                                 <div className="flex-1 flex items-center justify-center">
                                     <HeroicD20Icon active={character.inspiration} />
                                 </div>
                                 <div className="text-[8px] lg:text-[9px] font-bold uppercase text-center leading-tight text-gray-500 group-hover:text-gray-400">
                                     Heroic<br/>Inspiration
                                 </div>
                             </div>
                             <div
                                 className={`flex flex-col h-16 lg:h-20 border rounded overflow-hidden min-w-[150px] cursor-pointer transition-all duration-200 select-none ${
                                     character.currentHp === 0
                                         ? 'bg-red-950/40 border-red-600 shadow-[0_0_12px_rgba(239,68,68,0.3)] hover:border-red-400'
                                         : 'bg-[#1b1c20]/80 border-gray-600 hover:border-dnd-gold'
                                 }`}
                                 onClick={() => setShowHealthManager(true)}
                             >
                                 {character.currentHp === 0 ? (
                                     <>
                                         <div className="flex-grow flex items-center justify-between px-2.5 gap-2">
                                             <div className="flex flex-col">
                                                 <span className="text-[8px] font-extrabold text-red-400 uppercase tracking-widest flex items-center gap-1">
                                                     <AlertOctagon className="w-2.5 h-2.5" /> DYING
                                                 </span>
                                                 <span className="text-lg font-black text-white font-serif">0 <span className="text-gray-500 text-xs">/ {character.maxHp}</span></span>
                                             </div>
                                             <div className="flex flex-col gap-1 items-end">
                                                 {/* Mini hearts */}
                                                 <div className="flex items-center gap-0.5" title={`${character.deathSaves?.successes || 0}/3 Successes`}>
                                                     {[1, 2, 3].map(n => (
                                                         <Heart
                                                             key={`hs-${n}`}
                                                             className={`w-3 h-3 ${n <= (character.deathSaves?.successes || 0) ? 'fill-emerald-500 text-emerald-400' : 'text-gray-600'}`}
                                                         />
                                                     ))}
                                                 </div>
                                                 {/* Mini skulls */}
                                                 <div className="flex items-center gap-0.5" title={`${character.deathSaves?.failures || 0}/3 Failures`}>
                                                     {[1, 2, 3].map(n => (
                                                         <Skull
                                                             key={`fs-${n}`}
                                                             className={`w-3 h-3 ${n <= (character.deathSaves?.failures || 0) ? 'fill-red-600 text-red-500' : 'text-gray-600'}`}
                                                         />
                                                     ))}
                                                 </div>
                                             </div>
                                         </div>
                                         <div className="py-0.5 text-center border-t bg-red-950/80 border-red-800/60">
                                             <span className="text-[9px] font-bold uppercase text-red-300 tracking-wider">Death Saves (Click)</span>
                                         </div>
                                     </>
                                 ) : (
                                     <>
                                         <div className="flex-grow flex items-center justify-between px-3 gap-2">
                                             <div className="flex flex-col items-center"><span className="text-[9px] font-bold text-gray-500 uppercase">Current</span><span className="text-xl font-bold text-white">{character.currentHp}</span></div>
                                             <span className="text-gray-600 text-xl font-light">/</span>
                                             <div className="flex flex-col items-center"><span className="text-[9px] font-bold text-gray-500 uppercase">Max</span><span className="text-xl font-bold text-gray-400">{character.maxHp}</span></div>
                                             <div className="w-px h-8 bg-gray-700/50 mx-1"></div>
                                             <div className="flex flex-col items-center"><span className="text-[9px] font-bold text-gray-500 uppercase">Temp</span><span className="text-lg font-bold text-gray-300">{character.activeWildShape?.currentHp ?? character.tempHp ?? '--'}</span></div>
                                         </div>
                                         <div className="py-0.5 text-center border-t bg-[#0b0c0e]/50 border-gray-600/50">
                                             <span className="text-[9px] font-bold uppercase text-gray-500">Hit Points</span>
                                         </div>
                                     </>
                                 )}
                             </div>
                        </div>
                    </div>
                </div>
            </header>

            <footer className="lg:hidden fixed bottom-0 left-0 right-0 z-50 bg-[#121316] border-t border-[#3e4149] shadow-lg pb-safe">
                <div className="flex items-stretch justify-between w-full h-[64px] px-1">
                {(['stats', 'actions', ...(showSpellsTab ? ['spells'] : []), 'inventory', 'more'] as const).map((tab_btn) => (
                    <button key={tab_btn} onClick={() => tab_btn === 'more' ? setShowMobileMenu(true) : setActiveTab(tab_btn as any)} className={`flex flex-col items-center justify-center flex-1 rounded-lg transition-colors relative py-1 ${tab_btn === 'more' && showMobileMenu ? 'text-dnd-gold' : activeTab === tab_btn ? 'text-dnd-gold' : 'text-gray-500'}`}>
                        <div className={`${activeTab === tab_btn ? 'scale-110' : 'scale-100'} transition-transform duration-200`}>{tabIcons[tab_btn]}</div>
                        <span className="text-[8px] font-bold uppercase mt-1 tracking-wider leading-tight text-center">{tab_btn === 'inventory' ? 'Items' : tab_btn === 'stats' ? 'Home' : tab_btn === 'more' ? 'More' : tab_btn}</span>
                        {tab_btn === 'spells' && hasPendingSpells && (
                            <span className="absolute top-1 right-1/2 translate-x-2 w-2 h-2 bg-dnd-red rounded-full animate-pulse" />
                        )}
                    </button>
                ))}
                </div>
            </footer>

            {/* Mobile "More" bottom sheet */}
            {showMobileMenu && (
                <div className="lg:hidden fixed inset-0 z-[300] bg-black/60 backdrop-blur-sm" onClick={() => setShowMobileMenu(false)}>
                    <div className="absolute bottom-0 left-0 right-0 bg-[#1b1c20] border-t border-[#3e4149] rounded-t-2xl shadow-2xl animate-in slide-in-from-bottom duration-300 pb-safe max-h-[80vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
                        <div className="pt-3 pb-1 flex justify-center"><div className="w-10 h-1 rounded-full bg-gray-700"></div></div>
                        <div className="px-4 pb-5">
                            <div className="flex items-center justify-between mb-2 px-1">
                                <h3 className="text-[10px] font-black uppercase tracking-widest text-gray-500">More</h3>
                                <button onClick={() => setShowMobileMenu(false)} className="text-gray-500 hover:text-white p-1" aria-label="Close menu"><X size={18} /></button>
                            </div>
                            <div className="divide-y divide-gray-800/80 rounded-xl overflow-hidden border border-gray-800 bg-black/20">
                                {([
                                    { label: 'Features & Traits', sub: 'Class features, racial traits, feats', action: () => setActiveTab('features') },
                                    { label: 'Rules & Conditions', sub: 'Reference the rules of the game', action: () => setActiveTab('rules') },
                                    { label: 'Journal', sub: 'Quests, contacts, session notes', action: () => setActiveTab('log') },
                                    { label: 'Short Rest', sub: 'Spend hit dice to recover', action: () => handleRest('short') },
                                    { label: 'Long Rest', sub: 'Recover all resources', action: () => handleRest('long') },
                                    { label: 'Layout Manager', sub: 'Arrange widgets on your sheet', action: () => setShowLayoutManager(true) },
                                    { label: 'Character Vault', sub: 'Open the vault', action: onOpenVault },
                                    { label: 'Customize Dice', sub: 'Change dice colors & effects', action: () => setShowDiceCustomizerModal(true) },
                                ] as { label: string; sub: string; action: () => void }[]).map(item => (
                                    <button
                                        key={item.label}
                                        onClick={() => { setShowMobileMenu(false); item.action(); }}
                                        className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left active:bg-gray-800/60 transition-colors"
                                    >
                                        <div className="min-w-0">
                                            <div className="text-sm font-bold text-gray-200">{item.label}</div>
                                            <div className="text-[10px] text-gray-500 truncate">{item.sub}</div>
                                        </div>
                                        <span className="text-gray-600 shrink-0">&rsaquo;</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            <main className="min-h-0 flex-grow flex flex-col lg:flex-row overflow-hidden max-w-[1400px] mx-auto w-full relative font-scalable-text z-10 pt-safe-52 lg:pt-0 pb-[calc(10rem+env(safe-area-inset-bottom))] lg:pb-0">
                <aside className={`min-h-0 ${isSidePanelPinned && !!selectedDetail
                    ? "hidden lg:flex flex-col lg:w-[340px] xl:w-[320px] bg-[#121316]/85 border-r border-[#3e4149] p-4 gap-4 overflow-y-auto custom-scrollbar shrink-0"
                    : "hidden lg:flex lg:flex-col xl:grid xl:grid-cols-2 lg:w-[340px] xl:w-[600px] bg-[#121316]/85 border-r border-[#3e4149] p-4 gap-4 overflow-y-auto custom-scrollbar shrink-0"
                }`}>
                    <div className="flex flex-col gap-4">
                         {/* Active Form Widget removed */}
                        {layout.left.map((w, idx) => renderWidget(w, `left-${w}-${idx}`))}
                    </div>
                    <div className="flex flex-col h-full gap-4">
                        {layout.left.length === 0 && layout.right.length === 0 && (<div className={`flex flex-col items-center justify-center h-full border border-[#3e4149] rounded-lg ${WIDGET_BG} p-8 text-center animate-in fade-in zoom-in duration-500`}><div className="text-6xl mb-4 text-dnd-gold opacity-50">🛠️</div><h2 className="text-2xl font-serif text-white mb-2">Your Sheet is Empty</h2><p className="text-gray-400 mb-6 max-w-sm">This character sheet is a blank canvas. Start by adding widgets to track your abilities, skills, and gear.</p><button onClick={() => setShowLayoutManager(true)} className="px-8 py-3 bg-dnd-gold hover:bg-yellow-600 text-black font-bold uppercase rounded shadow-lg transition-all transform hover:scale-105">Start Building Sheet</button></div>)}
                        {layout.right.map((w, idx) => renderWidget(w, `right-${w}-${idx}`))}
                    </div>
                </aside>

                <section className={`min-h-0 flex-grow flex flex-col ${character.backgroundImageUrl ? "bg-[#121316]/85" : "bg-transparent"} overflow-hidden`}>
                    <nav className="hidden lg:flex items-center gap-2 px-4 py-2 bg-[#121316]/50 shrink-0 overflow-x-auto custom-scrollbar border-b border-[#3e4149]/40">
            {['actions', ...(showSpellsTab ? ['spells'] : []), 'inventory', 'features', 'rules', 'log'].map(tab_key => (
                <button
                    key={tab_key}
                    onClick={() => setActiveTab(tab_key as any)}
                    className={`flex items-center gap-2 px-4 py-2 text-xs font-bold uppercase tracking-widest rounded-lg transition-all whitespace-nowrap shadow-sm border relative ${activeTab === tab_key ? 'text-white border-dnd-red bg-dnd-red/20 ring-1 ring-dnd-red/50' : 'text-gray-500 border-[#3e4149]/50 bg-black/40 hover:text-gray-300 hover:border-gray-600 hover:bg-gray-800'}`}
                >
                    {tabIcons[tab_key]}
                    <span>{tab_key === 'log' ? 'Journal' : tab_key}</span>
                    {tab_key === 'spells' && hasPendingSpells && (
                        <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-dnd-red rounded-full border-2 border-[#121316] animate-pulse" />
                    )}
                </button>
            ))}
        </nav>

                    <div className="min-h-0 flex-grow overflow-y-auto custom-scrollbar p-4">
                        {activeTab === 'stats' && <StatsTab character={character} roll={roll} triggerRollMenu={triggerRollMenu} layout={layout} renderWidget={renderWidget} setShowLayoutManager={setShowLayoutManager} />}
                        {activeTab === 'actions' && (
                            <ErrorBoundary>
                                <ActionsTab character={character} roll={roll} triggerRollMenu={triggerRollMenu} setSelectedDetail={setSelectedDetail} getAttacks={getAttacks} bonusActionList={getBonusActions()} setShowCustomActionModal={setShowCustomActionModal} setShowHomebrewModal={(val, tab) => { setHomebrewInitialTab(tab); setShowHomebrewModal(val); }} spellSave={spellSave} spellMod={spellMod} setCharacter={setCharacter} />
                            </ErrorBoundary>
                        )}
                        {activeTab === 'spells' && <SpellsTab character={character} setCharacter={setCharacter} roll={roll} triggerRollMenu={triggerRollMenu} setSelectedDetail={setSelectedDetail} spellSave={effectiveSpellSave} spellAttackStr={spellAttackStr} spellMod={spellMod} setShowSpellManager={setShowSpellManager} setShowHomebrewModal={(val, tab) => { setHomebrewInitialTab(tab); setShowHomebrewModal(val); }} onPolymorphCast={() => { setCreatureModalMode('polymorph'); setShowCreatureModal(true); }} />}
                        {activeTab === 'inventory' && <InventoryTab character={character} currentWeight={currentWeight} maxWeight={maxWeight} maxAttunements={maxAttunements} encumbranceEnabled={character.encumbranceEnabled !== false} updateQuantity={updateQuantity} toggleAttunement={toggleAttunement} setSelectedDetail={setSelectedDetail} setShowItemSearchModal={(val, mode) => { setItemSearchMode(mode || 'search'); setShowItemSearchModal(val); }} setShowHomebrewModal={(val, tab) => { setHomebrewInitialTab(tab); setShowHomebrewModal(val); }} setCharacter={setCharacter} />}
                        {activeTab === 'features' && <FeaturesTab character={character} setCharacter={setCharacter} getAllFeatures={getAllFeaturesSorted} setSelectedDetail={setSelectedDetail} onTabChange={setActiveTab} setShowHomebrewModal={(val, tab) => { setHomebrewInitialTab(tab); setShowHomebrewModal(val); }} setShowCardOptionsModal={setShowCardOptionsModal} onShowFullScreen={() => setShowFullScreenFeatures(true)} />}
                        {activeTab === 'rules' && <RulesTab visibleRules={visibleRules} setSelectedDetail={setSelectedDetail} />}
                        {activeTab === 'log' && <LogTab character={character} setCharacter={setCharacter} onOpenVault={onOpenVault} setShowLayoutManager={setShowLayoutManager} handleRest={handleRest} />}
                    </div>
                </section>

                {!!selectedDetail && !isSidePanelPinned && (<div className="absolute inset-0 z-[150] bg-transparent" onClick={() => { setSelectedDetail(null); }}></div>)}
                <DetailSidePanel
                    item={selectedDetail}
                    character={character}
                    activeModifiers={activeModifiers}
                    onClose={() => setSelectedDetail(null)}
                    onAction={async (action, itm) => {
                        if (action === 'useItemWidget' || action === 'toggleItemWidget' || action === 'updateItemWidgetCounter') {
                            const instance = character.inventory.find(entry => entry.id === itm?.itemId);
                            if (!instance) return;
                            const widgets = getItemWidgets(instance);
                            const index = Number(itm.widgetIndex);
                            const widget = widgets[index];
                            if (!widget) return;
                            if (action === 'useItemWidget') {
                                if (widget.heal) roll(String(widget.heal), `Heal: ${widget.name || instance.name}`, undefined, result => {
                                    setCharacter(prev => ({ ...prev, currentHp: Math.min(prev.maxHp, prev.currentHp + result.total) }));
                                });
                                else if (widget.damage) roll(String(widget.damage), `Use: ${widget.name || instance.name}`);
                                else if (widget.save) roll(`1d20`, `DC ${widget.save.dc || 10} ${String(widget.save.ability || '').toUpperCase()} Save`);
                                return;
                            }
                            const nextWidgets = widgets.map((entry, i) => {
                                if (i !== index) return entry;
                                if (action === 'toggleItemWidget') return { ...entry, active: !entry.active };
                                const max = Number(entry.max || 0);
                                const current = Number(entry.current ?? max);
                                const delta = Number(itm.delta || 0);
                                return { ...entry, current: Math.max(0, Math.min(max, current + delta)) };
                            });
                            setCharacter(prev => ({ ...prev, inventory: prev.inventory.map(entry => entry.id === instance.id ? { ...entry, widgets: nextWidgets } : entry) }));
                            setSelectedDetail((prev: any) => prev ? { ...prev, widgets: nextWidgets } : prev);
                            return;
                        }
                        if (action === 'storeItemSpell' || action === 'removeStoredItemSpell' || action === 'useItemPatch') {
                            const instance = character.inventory.find(entry => entry.id === itm?.itemId);
                            if (!instance) return;
                            if (action === 'storeItemSpell') {
                                const spell = character.spells.find(entry => entry.index === itm.spellIndex)
                                    || (await fetchAllSpells()).find(entry => entry.index === itm.spellIndex);
                                if (!spell) return;
                                const widgets = getItemWidgets(instance);
                                const widgetIndex = Math.max(0, widgets.findIndex(widget => widget.type === 'spell_storage' && (!itm.widgetName || widget.name === itm.widgetName)));
                                const widget = widgets[widgetIndex];
                                if (!widget || widget.type !== 'spell_storage') return;
                                const level = Math.max(1, Number(spell.level || 1));
                                if (storedSpellLevels(widget) + level > Number(widget.capacity || 5)) {
                                    alert(`${instance.name} can store only ${widget.capacity || 5} levels of spells.`);
                                    return;
                                }
                                const nextWidgets = widgets.map((entry, index) => index !== widgetIndex ? entry : {
                                    ...entry,
                                    storedSpells: [...(entry.storedSpells || []), { index: spell.index, name: spell.name, level, castLevel: level, ability: spell.spellcastingAbility || character.spellcastingAbility, dc: itm.dc, attackBonus: itm.attackBonus }],
                                });
                                const nextInventory = character.inventory.map(entry => entry.id === instance.id ? { ...entry, widgets: nextWidgets } : entry);
                                setCharacter(await hydrateGrantedSpells({ ...character, inventory: nextInventory }));
                                setSelectedDetail((prev: any) => prev ? { ...prev, widgets: nextWidgets } : prev);
                                return;
                            }
                            if (action === 'removeStoredItemSpell') {
                                const nextWidgets = getItemWidgets(instance).map(widget => widget.type !== 'spell_storage' ? widget : {
                                    ...widget,
                                    storedSpells: (widget.storedSpells || []).filter((_, index) => index !== Number(itm.storedIndex)),
                                });
                                const nextInventory = character.inventory.map(entry => entry.id === instance.id ? { ...entry, widgets: nextWidgets } : entry);
                                setCharacter(await hydrateGrantedSpells({ ...character, inventory: nextInventory }));
                                setSelectedDetail((prev: any) => prev ? { ...prev, widgets: nextWidgets } : prev);
                                return;
                            }
                            if (action === 'useItemPatch') {
                                const nextWidgets = getItemWidgets(instance).map(widget => widget.type !== 'patches' ? widget : {
                                    ...widget,
                                    patches: (widget.patches || []).map(patch => patch.name === itm.patchName ? { ...patch, quantity: Math.max(0, patch.quantity - 1) } : patch),
                                });
                                const patch = getItemWidgets(instance).flatMap(widget => widget.patches || []).find(patch => patch.name === itm.patchName);
                                let detail = patch?.itemIndex ? await fetchEquipmentDetail(patch.itemIndex) : undefined;
                                if (!detail && patch?.name) {
                                    const allEquipment = await fetchEquipment();
                                    const baseName = String(patch.name).replace(/\s*\([^)]*\)\s*/g, '').trim().toLowerCase();
                                    const aliases: Record<string, string> = { 'bullseye lantern': 'lantern-bullseye', 'mirror': 'mirror-steel', 'rope': 'rope-hempen', 'pole': 'pole', 'sack': 'sack', 'dagger': 'dagger' };
                                    const wantedIndex = patch?.itemIndex || aliases[baseName] || baseName.replace(/[^a-z0-9]+/g, '-');
                                    detail = allEquipment.find((entry: any) => String(entry.name).toLowerCase() === baseName || String(entry.index).toLowerCase() === wantedIndex);
                                }
                                const created = detail
                                    ? { ...detail, id: `patch-${Date.now()}`, quantity: 1, equipped: false, attuned: false }
                                    : { id: `patch-${Date.now()}`, name: String(itm.patchName), quantity: 1, weight: 0, equipped: false, attuned: false } as any;
                                setCharacter(prev => {
                                    if (patch?.currency) {
                                        return {
                                            ...prev,
                                            currency: {
                                                ...prev.currency,
                                                [patch.currency.unit]: Number((prev.currency as any)?.[patch.currency.unit] || 0) + Number(patch.currency.amount || 0),
                                            },
                                            inventory: prev.inventory.map(entry => entry.id === instance.id ? { ...entry, widgets: nextWidgets } : entry),
                                        };
                                    }
                                    const existing = prev.inventory.find(entry =>
                                        entry.id !== instance.id
                                        && !entry.customized
                                        && ((created as any).index ? entry.index === (created as any).index : entry.name === created.name)
                                    );
                                    return {
                                        ...prev,
                                        inventory: existing
                                            ? prev.inventory.map(entry => entry.id === existing.id ? { ...entry, quantity: Number(entry.quantity || 1) + 1 } : entry.id === instance.id ? { ...entry, widgets: nextWidgets } : entry)
                                            : [...prev.inventory.map(entry => entry.id === instance.id ? { ...entry, widgets: nextWidgets } : entry), created as any],
                                    };
                                });
                                setSelectedDetail((prev: any) => prev ? { ...prev, widgets: nextWidgets } : prev);
                                return;
                            }
                        }
                        if (action === 'openItem') {
                            const target = character.inventory.find(entry => entry.id === itm?.id || (itm?.name && entry.name === itm.name));
                            if (target) setSelectedDetail(target);
                            return;
                        }
                        if (action === 'customizeItem') {
                            setInstanceCustomizingItem(itm);
                            return;
                        }
                        if (action === 'useItem') {
                            const use = itm?.use;
                            const consumes = Number(use?.consumes || 1);
                            if (itm?.on_use_grant) {
                                const grant = itm.on_use_grant;
                                setCharacter(prev => {
                                    const nextAbilities = { ...prev.abilities };
                                    const key = String(grant.target || '').toLowerCase() as keyof typeof nextAbilities;
                                    if (key in nextAbilities) {
                                        nextAbilities[key] = Math.min(Number(grant.max || 30), Number(nextAbilities[key]) + Number(grant.value || 0));
                                    }
                                    return {
                                        ...prev,
                                        abilities: nextAbilities,
                                        maxHp: calculateMaxHp({ ...prev, abilities: nextAbilities }),
                                        inventory: prev.inventory.map(entry => entry.id === itm.id ? { ...entry, quantity: Math.max(0, entry.quantity - consumes) } : entry).filter(entry => entry.quantity > 0),
                                    };
                                });
                                setSelectedDetail(null);
                                return;
                            }
                            const tempEffect = (itm?.effects || []).find((effect: any) => String(effect.target || '').toLowerCase() === 'temp_hp');
                            if (tempEffect) {
                                setCharacter(prev => ({
                                    ...prev,
                                    tempHp: Math.max(prev.tempHp || 0, Number(tempEffect.value || 0)),
                                    inventory: prev.inventory.map(entry => entry.id === itm.id ? { ...entry, quantity: Math.max(0, entry.quantity - consumes) } : entry).filter(entry => entry.quantity > 0),
                                }));
                                setSelectedDetail(null);
                                return;
                            }
                            if (use?.heal) {
                                roll(use.heal, `Heal: ${itm.name}`, undefined, (result) => {
                                    setCharacter(prev => ({
                                        ...prev,
                                        currentHp: Math.min(prev.maxHp, prev.currentHp + result.total),
                                        inventory: prev.inventory.map(entry => entry.id === itm.id ? { ...entry, quantity: Math.max(0, entry.quantity - consumes) } : entry).filter(entry => entry.quantity > 0),
                                    }));
                                });
                            } else if (use?.damage) {
                                roll(use.damage, `Use: ${itm.name}`, undefined, (result) => {
                                    setCharacter(prev => ({
                                        ...prev,
                                        inventory: prev.inventory.map(entry => entry.id === itm.id ? { ...entry, quantity: Math.max(0, entry.quantity - consumes) } : entry).filter(entry => entry.quantity > 0),
                                    }));
                                });
                            } else {
                                setCharacter(prev => ({
                                    ...prev,
                                    inventory: prev.inventory.map(entry => entry.id === itm.id ? { ...entry, quantity: Math.max(0, entry.quantity - consumes) } : entry).filter(entry => entry.quantity > 0),
                                }));
                            }
                            setSelectedDetail(null);
                            return;
                        }
                        if (action === 'toggleFeatureUsage') {
                            if (itm?.name === 'Eldritch Cannon' && Number(itm.value || 0) > 0 && !character.activeEldritchCannon) {
                                setShowEldritchCannonModal(true);
                                return;
                            }
                            setCharacter(prev => {
                                const newUsage = { ...prev.featureUsage };
                                if (newUsage[itm.name]) {
                                    if (itm.value !== undefined) {
                                        newUsage[itm.name].current = Math.max(0, Math.min(newUsage[itm.name].max, newUsage[itm.name].max - itm.value));
                                    } else if (itm.delta !== undefined) {
                                        newUsage[itm.name].current = Math.max(0, Math.min(newUsage[itm.name].max, newUsage[itm.name].current + itm.delta));
                                    }
                                }
                                return { ...prev, featureUsage: newUsage };
                            });
                        }
                        if (action === 'toggleEquip') toggleEquipped(itm.id);
                        if (action === 'toggleAttune') toggleAttunement(itm.id);
                        if (action === 'toggleFlag') toggleItemFlag(itm.id, itm.flag);
                        if (action === 'updateItem') {
                            setCharacter(prev => ({
                                ...prev,
                                inventory: prev.inventory.map(i => i.id === itm.id ? { ...i, ...itm.updates } : i)
                            }));
                        }
                        if (action === 'pickCard') handlePickACard();
                        if (action === 'chiromancy') {
                            const log = {
                                timestamp: Date.now(),
                                label: 'Chiromancy',
                                formula: 'Advantage',
                                total: 0,
                                rolls: [],
                                details: 'Granted advantage on next roll to target.'
                            };
                            setLogs(prev => [log, ...prev].slice(0, 50));
                        }
                        if (action === 'duplicate') {
                            if (isSpell(itm)) {
                                setDuplicateSpell(itm);
                                setShowCustomSpellModal(true);
                            } else {
                                setDuplicateItem(itm.details || itm);
                                setItemSearchMode('custom');
                                setShowItemSearchModal(true);
                            }
                            setSelectedDetail(null);
                        }
                        if (action === 'cast') {
                            if (isSpell(itm)) {
                                roll((itm as any).formula || '1d20', `Casting ${itm.name}`);

                                // Trigger Polymorph Modal
                                if (itm.name === 'Polymorph') {
                                    setCreatureModalMode('polymorph');
                                    setShowCreatureModal(true);
                                }

                                // If it's a leveled spell, consume slot if possible
                                if (itm.level > 0) {
                                    setCharacter(prev => {
                                        const newSlots = { ...prev.spellSlots };
                                        if (newSlots[itm.level] && newSlots[itm.level].current > 0) {
                                            newSlots[itm.level] = { ...newSlots[itm.level], current: newSlots[itm.level].current - 1 };
                                        }
                                        return { ...prev, spellSlots: newSlots };
                                    });
                                }
                            }
                        }
                        if (action === 'transferToParty') {
                            if (character.campaign_id) {
                                const cmpId = character.campaign_id;
                                const itemToTransfer = itm;
                                const requestedQty = typeof itm.transferQty === 'number' ? itm.transferQty : (typeof itm.amount === 'number' ? itm.amount : 1);
                                let actualTransfer = requestedQty;
                                const newPersonalInv = character.inventory.map(i => {
                                    if (i.id === itemToTransfer.id) {
                                        actualTransfer = Math.min(i.quantity, requestedQty);
                                        return { ...i, quantity: i.quantity - actualTransfer };
                                    }
                                    return i;
                                }).filter(i => i.quantity > 0);
                                setCharacter(prev => ({ ...prev, inventory: newPersonalInv }));

                                loadPartyInventory(cmpId).then(async (data) => {
                                    const partyCopy = [...(data.inventory || [])];
                                    const existingIdx = partyCopy.findIndex(i => i.name.toLowerCase() === itemToTransfer.name.toLowerCase());
                                    if (existingIdx >= 0) {
                                        partyCopy[existingIdx] = {
                                            ...partyCopy[existingIdx],
                                            quantity: partyCopy[existingIdx].quantity + actualTransfer
                                        };
                                    } else {
                                        partyCopy.push({
                                            ...itemToTransfer,
                                            id: `party-item-${Date.now()}-${Math.random().toString(36).substring(2,6)}`,
                                            quantity: actualTransfer,
                                            equipped: false,
                                            attuned: false
                                        });
                                    }
                                    await savePartyInventory(cmpId, partyCopy, data.currency || { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
                                });
                            }
                            setSelectedDetail(null);
                        }
                        if (action === 'claimToPersonal') {
                            if (character.campaign_id) {
                                const cmpId = character.campaign_id;
                                const partyItem = itm;
                                const requestedQty = typeof partyItem.transferQty === 'number' ? partyItem.transferQty : (typeof partyItem.amount === 'number' ? partyItem.amount : 1);

                                loadPartyInventory(cmpId).then(async (data) => {
                                    const partyCopy = data.inventory || [];
                                    let actualClaim = requestedQty;
                                    const updatedParty = partyCopy.map((i: any) => {
                                        if (i.id === partyItem.id || i.name.toLowerCase() === partyItem.name.toLowerCase()) {
                                            actualClaim = Math.min(i.quantity, requestedQty);
                                            return { ...i, quantity: i.quantity - actualClaim };
                                        }
                                        return i;
                                    }).filter((i: any) => i.quantity > 0);

                                    await savePartyInventory(cmpId, updatedParty, data.currency || { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });

                                    setCharacter(prev => {
                                        const personalCopy = [...prev.inventory];
                                        const existingIdx = personalCopy.findIndex(i => i.name.toLowerCase() === partyItem.name.toLowerCase());
                                        if (existingIdx >= 0) {
                                            personalCopy[existingIdx] = {
                                                ...personalCopy[existingIdx],
                                                quantity: personalCopy[existingIdx].quantity + actualClaim
                                            };
                                        } else {
                                            personalCopy.push({
                                                ...partyItem,
                                                id: `item-${Date.now()}-${Math.random().toString(36).substring(2,6)}`,
                                                quantity: actualClaim,
                                                equipped: false,
                                                attuned: false
                                            });
                                        }
                                        return { ...prev, inventory: personalCopy };
                                    });
                                });
                            }
                            setSelectedDetail(null);
                        }
                        if (action === 'remove') {
                            if ('quantity' in itm) updateQuantity(itm.id, 0);
                            else setCharacter(prev => ({ ...prev, spells: prev.spells.filter(s => s.index !== itm.index || s.sourceClassIndex !== itm.sourceClassIndex) }));
                            setSelectedDetail(null);
                        }
                    }}
                    isPinned={isSidePanelPinned}
                    onTogglePin={() => setIsSidePanelPinned(!isSidePanelPinned)}
                    isFavorite={selectedDetail ? character.favorites.includes(getEntityId(selectedDetail)) : false}
                    onToggleFavorite={() => { if (selectedDetail) toggleFavorite(getEntityId(selectedDetail)); }}
                />
            </main>
            <CreatureManagerModal
                isOpen={showCreatureModal}
                onClose={() => setShowCreatureModal(false)}
                character={character}
                mode={creatureModalMode}
                onAction={handleCreatureAction}
                onAddCustom={(creature) => setCharacter(prev => ({...prev, customCreatures: [...(prev.customCreatures || []), creature]}))}
                onRemoveCustom={(id) => setCharacter(prev => ({...prev, customCreatures: (prev.customCreatures || []).filter(b => b.index !== id)}))}
                onOpenForge={() => { setHomebrewInitialTab('creature'); setShowHomebrewModal(true); setShowCreatureModal(false); }}
            />
            <SpellManagerModal
                character={character}
                isOpen={showSpellManager}
                onClose={() => setShowSpellManager(false)}
                onUpdateSpells={(spells) => setCharacter(prev => ({...prev, spells}))}
                onUpdateSpellbook={(spellbook) => setCharacter(prev => ({...prev, spellbook}))}
                onAddCustom={() => setShowCustomSpellModal(true)}
                onDuplicateToHomebrew={(spell) => handleDuplicateToHomebrew('spell', spell)}
            />

            {/* Full Screen Features Modal */}
            {showFullScreenFeatures && (
                <div
                    className="fixed inset-0 bg-black/95 z-[500] flex flex-col p-4 md:p-8 backdrop-blur-xl animate-in fade-in duration-300"
                    onClick={() => setShowFullScreenFeatures(false)}
                >
                    <div
                        className="max-w-7xl mx-auto w-full flex flex-col h-full bg-[#1b1c20] border border-gray-800 rounded-2xl shadow-2xl overflow-hidden"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Header */}
                        <div className="p-6 border-b border-gray-800 bg-[#121316] flex justify-between items-center">
                            <div className="flex items-center gap-4">
                                <div className="p-3 bg-dnd-gold/10 rounded-xl">
                                    <Maximize size={24} className="text-dnd-gold" />
                                </div>
                                <div>
                                    <h2 className="text-2xl font-serif text-white">All Features & Traits</h2>
                                    <p className="text-[10px] text-gray-500 uppercase font-black tracking-widest mt-1">Comprehensive Archive of your character's abilities</p>
                                </div>
                            </div>
                            <button
                                onClick={() => setShowFullScreenFeatures(false)}
                                className="p-2 hover:bg-white/5 rounded-full text-gray-500 hover:text-white transition-colors"
                            >
                                <X size={24} />
                            </button>
                        </div>

                        {/* Search Bar */}
                        <div className="p-6 bg-black/20 border-b border-gray-800">
                            <div className="relative max-w-2xl mx-auto">
                                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" size={20} />
                                <input
                                    autoFocus
                                    type="text"
                                    placeholder="Search by name or description..."
                                    value={fullScreenFeaturesSearch}
                                    onChange={(e) => setFullScreenFeaturesSearch(e.target.value)}
                                    className="w-full bg-[#0b0c0e] border border-gray-700 rounded-xl py-4 pl-12 pr-4 text-white font-serif focus:border-dnd-gold outline-none shadow-inner transition-all"
                                />
                            </div>
                        </div>

                        {/* Content */}
                        <div className="flex-grow overflow-y-auto p-6 custom-scrollbar">
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                                {getAllFeaturesSorted()
                                    .filter(f =>
                                        f.name.toLowerCase().includes(fullScreenFeaturesSearch.toLowerCase()) ||
                                        getTextString(f.desc).toLowerCase().includes(fullScreenFeaturesSearch.toLowerCase())
                                    )
                                    .map(feat => (
                                    <div
                                        key={feat.uniqueId}
                                        className="bg-black/40 border border-gray-800 rounded-xl p-6 transition-all flex flex-col h-full"
                                    >
                                        <div className="flex justify-between items-start mb-4">
                                            <h3 className="font-bold text-lg text-white group-hover:text-dnd-gold transition-colors">{feat.name}</h3>
                                            <span className={`px-2 py-0.5 rounded text-[10px] uppercase font-bold border ${
                                                feat.type === 'Class' ? 'bg-blue-900/20 border-blue-800 text-blue-400' :
                                                feat.type === 'Race' ? 'bg-green-900/20 border-green-800 text-green-400' :
                                                'bg-orange-900/20 border-orange-800 text-orange-400'
                                            }`}>
                                                {feat.source || feat.type}
                                            </span>
                                        </div>
                                        <div className="text-[10px] text-gray-500 font-mono mb-4">
                                            {feat.level === '-' ? 'Base Feature' : `Level ${feat.level}`}
                                        </div>
                                        <div className="text-sm text-gray-400 font-serif leading-relaxed flex-grow space-y-3 markdown-body">
                                            {feat.desc ? (
                                                Array.isArray(feat.desc) ? (
                                                    <Markdown>{feat.desc.join('\n\n')}</Markdown>
                                                ) : (
                                                    <Markdown>{feat.desc}</Markdown>
                                                )
                                            ) : (
                                                <p className="italic text-gray-600">No description available.</p>
                                            )}
                                        </div>
                                    </div>
                                ))}
                                {getAllFeaturesSorted().filter(f =>
                                    f.name.toLowerCase().includes(fullScreenFeaturesSearch.toLowerCase()) ||
                                    getTextString(f.desc).toLowerCase().includes(fullScreenFeaturesSearch.toLowerCase())
                                ).length === 0 && (
                                    <div className="col-span-full py-20 text-center">
                                        <div className="text-4xl mb-4 opacity-20">🔍</div>
                                        <h3 className="text-xl font-serif text-gray-500">No features match your search.</h3>
                                        <button onClick={() => setFullScreenFeaturesSearch('')} className="mt-4 text-dnd-gold hover:underline font-bold uppercase text-xs">Clear Search</button>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
