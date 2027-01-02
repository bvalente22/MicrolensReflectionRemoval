// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRProfilesDialog.js - Released 2027-01-01
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.46
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

/*
 * The telescope-profile windows (milestone M11b; design 7.23, "Profiles",
 * D75 to D78): Save to profile, which shows what will be written and writes
 * on [Save] only, and Profiles, the list of saved telescopes with Rename,
 * Delete, Forget results, Export and Import. Both are modal child windows of
 * the main dialog. The store is pi/MLRProfileStore.js over
 * core/MLRProfiles.js. D287: both hold the telescope's vanes and their angles;
 * D288: the Profiles window edits the selected telescope. D464: it offers a
 * profile for the telescope that took the image, when there is none. D471: a
 * telescope's type, refractor or reflector.
 */

#ifndef __MLRProfilesDialog_js
#define __MLRProfilesDialog_js

#include <pjsr/CheckState.jsh>

/*
 * D471: the Type list of the Profiles window: type (MLRTrainType(); "": not
 * known yet), its text there and in the list of telescopes.
 */
var MLR_PROFILE_TYPES = [
   { type: "",          text: "Choose...", list: "-" },
   { type: "refractor", text: "Refractor", list: "refractor" },
   { type: "reflector", text: "Reflector", list: "reflector" }
];

/*
 * A one-line text prompt: { text } on OK, null on Cancel.
 */
var MLRTextPromptDialog = class extends Dialog
{
   constructor( title, label, text, tip )
   {
      super();
      this.windowTitle = title;
      const self = this;
      const row = new HorizontalSizer;
      row.spacing = 6;
      const l = new Label( this );
      l.text = label;
      l.textAlignment = TextAlign_Right|TextAlign_VertCenter;
      row.add( l );
      this.edit = new Edit( this );
      this.edit.text = text || "";
      this.edit.setScaledMinWidth( 280 );
      this.edit.toolTip = MLRTip( tip || "" );
      row.add( this.edit, 100 );
      const buttons = new HorizontalSizer;
      buttons.spacing = 6;
      buttons.addStretch();
      const ok = new PushButton( this );
      ok.text = "OK";
      ok.toolTip = MLRTip( "Use this name." );
      ok.onClick = function()
      {
         self.ok();
      };
      buttons.add( ok );
      const cancel = new PushButton( this );
      cancel.text = "Cancel";
      cancel.toolTip = MLRTip( "Leave without changing anything." );
      cancel.onClick = function()
      {
         self.cancel();
      };
      buttons.add( cancel );
      this.sizer = new VerticalSizer;
      this.sizer.margin = 8;
      this.sizer.spacing = 8;
      this.sizer.add( row );
      this.sizer.add( buttons );
      this.adjustToContents();
      MLRGuardWindow( this );
   }
};

/*
 * Save to profile (design 7.23, D76): the telescope to save under (the
 * matched one, another saved one, or a new one by name), the filter and
 * binning, what will be written, and [Save] [Cancel]. Nothing is written
 * here: choice is { trainId (null: new), name, vanes, anglesDeg } on Save.
 *
 * info: { trains: [ MLROpticalTrain ], matchedId, matchedHow, key,
 *         filterText, lines: [ text ], notes: [ text ], counts: { trainId:
 *         count saved for key }, vanes: { trainId ("": a new one):
 *         MLRProfileVanesOf() } }.
 */
var MLRSaveProfileDialog = class extends Dialog
{
   constructor( info )
   {
      super();
      this.windowTitle = "Save to profile";
      this.info = info;
      this.choice = null;
      const self = this;
      const sizer = new VerticalSizer;
      sizer.margin = 8;
      sizer.spacing = 6;

      const scopeRow = new HorizontalSizer;
      scopeRow.spacing = 6;
      const sl = new Label( this );
      sl.text = "Telescope:";
      sl.textAlignment = TextAlign_Right|TextAlign_VertCenter;
      scopeRow.add( sl );
      this.trainCombo = new ComboBox( this );
      for ( const t of info.trains )
         this.trainCombo.addItem( t.name + ((t.id === info.matchedId) ? "  (" + info.matchedHow + ")" : "") );
      this.trainCombo.addItem( "New telescope ..." );
      const k = info.trains.findIndex( t => t.id === info.matchedId );
      this.trainCombo.currentItem = (k >= 0) ? k : info.trains.length;
      this.trainCombo.toolTip = MLRTip( "The saved telescope this pattern is kept under. The next image taken with it and the same " +
                                "filter starts its search from this pattern." );
      this.trainCombo.onItemSelected = function()
      {
         self.m_Update();
      };
      scopeRow.add( this.trainCombo, 100 );
      sizer.add( scopeRow );

      const nameRow = new HorizontalSizer;
      nameRow.spacing = 6;
      const nl = new Label( this );
      nl.text = "New name:";
      nl.textAlignment = TextAlign_Right|TextAlign_VertCenter;
      nameRow.add( nl );
      this.nameEdit = new Edit( this );
      this.nameEdit.text = info.suggestedName || "";
      this.nameEdit.toolTip = MLRTip( "A name for this telescope. It is written into the file when you export profiles, so leave out " +
                              "anything you would not share." );
      this.nameEdit.onTextUpdated = function()
      {
         self.m_Update();
      };
      nameRow.add( this.nameEdit, 100 );
      sizer.add( nameRow );

      // D287: the telescope's vanes, kept for all its filters
      const vanesRow = new HorizontalSizer;
      vanesRow.spacing = 6;
      this.vanesCheck = new CheckBox( this );
      this.vanesCheck.text = "The telescope has vanes, at";
      this.vanesCheck.toolTip = MLRTip( "Tick if the telescope has spider vanes holding its secondary mirror. The next image taken " +
                                "with this profile then looks for their shadows. Unticked, the tool does not look for them." );
      this.vanesCheck.onCheck = function()
      {
         self.vanesByHand = true;
         self.m_Update();
      };
      vanesRow.add( this.vanesCheck );
      this.anglesEdit = new Edit( this );
      this.anglesEdit.setFixedWidth( this.font.width( "000.0, 000.0MM" ) );
      this.anglesEdit.toolTip = MLRTip( "The angles of the vanes in degrees, as they lie on this camera's images: 0 is along the image's " +
                                "width and angles grow clockwise, so 40, 129.5 is a cross of four vanes. Leave it empty when you do not know them; the tool then searches for them. " +
                                "If you turn the camera on the telescope, save the profile again." );
      this.anglesEdit.onTextUpdated = function()
      {
         self.vanesByHand = true;
         self.m_Update();
      };
      vanesRow.add( this.anglesEdit );
      this.anglesNote = new Label( this );
      this.anglesNote.text = "";
      vanesRow.add( this.anglesNote, 100 );
      this.vanesByHand = false;
      sizer.add( vanesRow );

      this.filterLabel = new Label( this );
      this.filterLabel.text = info.filterText;
      this.filterLabel.toolTip = MLRTip( "Patterns are kept per filter and binning: the reflections of two filters of one wheel differ." );
      sizer.add( this.filterLabel );

      this.text = new TextBox( this );
      this.text.readOnly = true;
      this.text.setScaledMinSize( 560, 130 );
      this.text.toolTip = MLRTip( "What will be written. Only the pattern's numbers are kept: no file name, date or position in the sky." );
      sizer.add( this.text, 100 );

      const buttons = new HorizontalSizer;
      buttons.spacing = 6;
      buttons.addStretch();
      this.saveButton = new PushButton( this );
      this.saveButton.text = "Save";
      this.saveButton.toolTip = MLRTip( "Keep this pattern under the telescope and filter shown." );
      this.saveButton.onClick = function()
      {
         self.choice = self.answer();
         self.ok();
      };
      buttons.add( this.saveButton );
      const cancel = new PushButton( this );
      cancel.text = "Cancel";
      cancel.toolTip = MLRTip( "Leave without saving anything." );
      cancel.onClick = function()
      {
         self.cancel();
      };
      buttons.add( cancel );
      sizer.add( buttons );
      this.sizer = sizer;
      this.m_Update();
      this.adjustToContents();
      MLRGuardWindow( this );
   }

   /*
    * What [Save] answers for the fields as they stand.
    */
   answer()
   {
      const k = this.trainCombo.currentItem;
      const typed = MLRVaneAnglesFromText( this.anglesEdit.text );
      return Object.assign( (k < this.info.trains.length) ? { trainId: this.info.trains[k].id, name: this.info.trains[k].name } :
                                                            { trainId: null, name: this.nameEdit.text.trim() },
                            { vanes: this.vanesCheck.checked,
                              anglesDeg: (this.vanesCheck.checked && typed.anglesDeg !== null) ? typed.anglesDeg : [] } );
   }

   m_Update()
   {
      const k = this.trainCombo.currentItem;
      const isNew = k >= this.info.trains.length;
      this.nameEdit.enabled = isNew;
      // D287: the vanes offered for this telescope, until they are changed
      const offer = this.info.vanes[isNew ? "" : this.info.trains[k].id];
      if ( !this.vanesByHand )
      {
         this.vanesCheck.checked = offer.vanes;
         this.anglesEdit.text = MLRVaneAnglesText( offer.anglesDeg );
         // (setting the fields is not the user's hand)
         this.vanesByHand = false;
      }
      const typed = MLRVaneAnglesFromText( this.anglesEdit.text );
      this.anglesEdit.enabled = this.vanesCheck.checked;
      this.anglesNote.text = (this.vanesCheck.checked && typed.problem.length > 0) ? typed.problem :
                             ((this.vanesByHand || !this.vanesCheck.checked) ? "" :
                              ( { hand: "drawn by hand", found: "found in this image", profile: "seen in this image",
                                  train: "from the profile", none: "not known: searched for" } )[offer.from]);
      const lines = [ "Will be saved:" ].concat( this.info.lines.map( l => "  " + l ) );
      if ( !isNew )
      {
         const n = this.info.counts[this.info.trains[k].id] || 0;
         lines.push( (n > 0) ? "It replaces what was saved for this filter (saved " + n + " time" + ((n === 1) ? "" : "s") +
                               " so far)." : "Nothing was saved for this filter before." );
         // D384: the obstruction typed over this profile's own
         const over = this.info.over;
         if ( over !== null && over !== undefined && over.trainId === this.info.trains[k].id )
            lines.push( "The obstruction you typed, " + Math.round( 100*over.obstruction ) + " %, takes the place of the profile's " +
                        Math.round( 100*this.info.trains[k].obstruction ) + " %." );
      }
      for ( const note of this.info.notes )
         lines.push( "Note: " + note );
      this.text.text = lines.join( "\n" );
      this.saveButton.enabled = (!isNew || this.nameEdit.text.trim().length > 0) &&
                                !(this.vanesCheck.checked && typed.problem.length > 0);
   }
};

/*
 * The Profiles window (design 7.23): the telescopes, shipped and saved, and
 * what to do with them. dialog: the main dialog (its status line); the
 * store is read and written through pi/MLRProfileStore.js.
 *
 * M11r (design 7.35, D237): under the list, the selected telescope's
 * obstruction and the box Vanes (spider), three states: ticked (vanes
 * true), unticked (false), grey (no vanes field: by the optic). D288: the
 * obstruction, the vanes' angles, the aperture and the focal length are
 * edited there too (setFields()).
 *
 * D337 (owner, 2026-12-26): what is edited, the name too, is a draft
 * (drafts: per telescope, the whole of it) until Save; the row and the line
 * under the fields say so, and Close asks when there are drafts (leave()).
 * Delete, Forget results and Import ask first and act at once. After
 * execute(): changed (the store was written), and onImage: the telescope
 * whose vanes the user wants to set on the image, or null.
 *
 * D464 (the owner, 2026-12-31; design 7.107): the telescope that took the
 * image stands in the list when it has no profile (offered: its id, in fresh
 * without a draft), filled in from the image, to be completed and kept with
 * Save; left alone, it is no change and Close does not ask. missing: the
 * telescopes whose obstruction nobody knows yet (the field is empty, and Save
 * asks for it: 0 would say that it is a refractor).
 *
 * D471 (the owner, 2027-01-01; design 7.114): Type, Refractor or Reflector, in
 * front of the obstruction (setType()) and in the list. It is kept with the
 * telescope as its obstruction, 0 for a refractor: MLRTrainType(). missing of
 * a telescope made a reflector by hand, until its obstruction is typed, is
 * "reflector".
 */
var MLRProfilesDialog = class extends Dialog
{
   constructor( dialog )
   {
      super();
      // (Control.dialog is PJSR's own, read-only: the owner is mainDialog)
      this.mainDialog = dialog;
      this.windowTitle = "Telescope profiles";
      this.changed = false;
      this.drafts = {};
      // D364: the telescopes made here and not saved yet, by id: { train (as
      // made), camera (a new one, or null) }; the ids of those saved
      this.fresh = {};
      this.made = [];
      this.missing = {};
      this.offered = null;
      this.offerText = "";
      this.onImage = null;
      const self = this;
      const sizer = new VerticalSizer;
      sizer.margin = 8;
      sizer.spacing = 6;
      this.list = new TreeBox( this );
      this.list.numberOfColumns = 7;
      this.list.headerVisible = true;
      this.list.rootDecoration = false;
      this.list.alternateRowColor = true;
      for ( const [ k, t ] of [ "Telescope", "Camera", "Focal length", "Focal ratio", "Saved patterns", "Kind", "Type" ].entries() )
         this.list.setHeaderText( k, t );
      this.list.setScaledMinSize( 640, 200 );
      this.list.toolTip = MLRTip( "The telescopes the tool knows. 'Saved patterns' lists the filters and binnings with a pattern " +
                          "kept by Save to profile. Shipped telescopes come with the tool; saved ones are yours." );
      this.list.onCurrentNodeUpdated = function()
      {
         self.m_Enable();
         if ( self.m_IsOffered( self.m_Selected() ) )
            self.m_Say( "" );
      };
      sizer.add( this.list, 100 );
      // M11r (D237): the selected telescope's obstruction and its vanes
      const optic = new HorizontalSizer;
      optic.spacing = 12;
      const Field = ( text, unit, precision, hi, chars, tip, apply ) =>
      {
         const e = new NumericEdit( this );
         e.label.text = text;
         e.setReal( true );
         e.setPrecision( precision );
         e.setRange( 0, hi );
         e.edit.setFixedWidth( this.font.width( chars ) );
         e.sizer.addSpacing( 4 );
         const u = new Label( this );
         u.text = unit;
         e.sizer.add( u );
         e.toolTip = MLRTip( tip );
         e.onValueUpdated = function( value )
         {
            const t = self.m_Selected();
            if ( t !== null )
               self.setFields( t.id, apply( value ) );
         };
         e.edit.onTextUpdated = function()
         {
            self.m_Typing();
         };
         return e;
      };
      // D471
      const tl = new Label( this );
      tl.text = "Type:";
      tl.textAlignment = TextAlign_Right|TextAlign_VertCenter;
      const type = new HorizontalSizer;
      type.spacing = 4;
      type.add( tl );
      this.typeCombo = new ComboBox( this );
      for ( const q of MLR_PROFILE_TYPES )
         this.typeCombo.addItem( q.text );
      this.typeCombo.toolTip = tl.toolTip = MLRTip( "Refractor: a telescope with lenses in front and nothing in the middle of its aperture. Its reflections are " +
                                                    "filled discs. Reflector: a telescope with a secondary mirror in front, such as a Newtonian, a Ritchey-" +
                                                    "Chretien or a Schmidt-Cassegrain. Its reflections are rings with a hole. It is saved with the telescope." );
      this.typeCombo.onItemSelected = function( k )
      {
         self.typeChosen( MLR_PROFILE_TYPES[k].type );
      };
      type.add( this.typeCombo );
      optic.add( type );
      this.obstructionEdit = Field( "Obstruction:", "%", 0, 90, "000M",
                                      "The selected telescope's central obstruction: the diameter of its secondary mirror as a share of the " +
                                      "aperture. Greyed for a refractor, which has none.", v => ( { obstruction: v/100 } ) );
      // D464: left empty, an obstruction that is not known stays so (the field
      // itself would make it 0); a 0 typed there is one that is known
      const evaluate = this.obstructionEdit.evaluate;
      this.obstructionEdit.evaluate = function()
      {
         const t = self.m_Selected();
         const unknown = t !== null && self.missing[t.id] !== undefined;
         if ( unknown && this.edit.text.trim().length === 0 )
            return;
         evaluate.call( this );
         if ( unknown && self.missing[t.id] !== undefined )
            self.setFields( t.id, { obstruction: this.value/100 } );
      };
      optic.add( this.obstructionEdit );
      this.vanesCheck = new CheckBox( this );
      this.vanesCheck.text = "Vanes (spider)";
      this.vanesCheck.tristate = true;
      this.vanesCheck.toolTip = MLRTip( "Tick if the telescope has spider vanes holding its secondary mirror. Unticked, the tool " +
                                "does not look for their straight shadows in the reflections. Grey: by the optic (yes " +
                                "for a reflector, no for a refractor)." );
      this.vanesCheck.onCheck = function()
      {
         self.vanesChanged();
      };
      optic.add( this.vanesCheck );
      const al = new Label( this );
      al.text = "at";
      al.textAlignment = TextAlign_Right|TextAlign_VertCenter;
      optic.add( al );
      this.anglesEdit = new Edit( this );
      this.anglesEdit.setFixedWidth( this.font.width( "000.0, 000.0MM" ) );
      this.anglesEdit.toolTip = MLRTip( "The angles of the vanes in degrees, as they lie on this telescope's images: 0 is along the " +
                                "image's width and angles grow clockwise, so 40, 129.5 is a cross of four vanes. They change " +
                                "when the camera is turned on the telescope. Empty: not known, the tool searches for them." );
      this.anglesEdit.onEditCompleted = function()
      {
         self.anglesTyped();
      };
      this.anglesEdit.onTextUpdated = function()
      {
         self.m_Typing();
      };
      optic.add( this.anglesEdit );
      this.onImageButton = new PushButton( this );
      this.onImageButton.text = "Set on image...";
      this.onImageButton.toolTip = MLRTip( "Close this window and draw the vanes on the image: a cross with round grips lies on a " +
                                   "reflection, and you turn it until it covers the dark lines. Keep angles in profile, in " +
                                   "the main window, then puts the angles here. Needs an image in which ring-shaped " +
                                   "reflections were found." );
      this.onImageButton.onClick = function()
      {
         self.setOnImage();
      };
      optic.add( this.onImageButton );
      this.apertureEdit = Field( "Aperture:", "mm", 1, 20000, "00000.0M",
                                   "The selected telescope's aperture. With the focal length it gives the focal ratio when the " +
                                   "image's information has none. 0: not known.", v => ( { apertureMm: (v > 0) ? v : null } ) );
      optic.add( this.apertureEdit );
      this.focalEdit = Field( "Focal length:", "mm", 1, 100000, "00000.0M",
                                "The selected telescope's focal length. The tool picks a telescope by itself when the image's " +
                                "focal length is within 2 % of it. 0: not known.", v => ( { focalLengthMm: (v > 0) ? v : null } ) );
      optic.add( this.focalEdit );
      optic.addStretch();
      sizer.add( optic );
      this.note = new Label( this );
      this.note.text = "";
      this.note.textAlignment = TextAlign_Left|TextAlign_Top;
      // (two lines: what was said and is not saved, and what is not known)
      this.note.setFixedHeight( 2*this.font.lineSpacing + 6 );
      this.note.toolTip = MLRTip( "Whether your changes are saved, and why a value was not taken." );
      sizer.add( this.note );
      const buttons = new HorizontalSizer;
      buttons.spacing = 6;
      const Button = ( text, tip, fn ) =>
      {
         const b = new PushButton( this );
         b.text = text;
         b.toolTip = MLRTip( tip );
         b.onClick = function()
         {
            fn();
         };
         buttons.add( b );
         return b;
      };
      this.newButton = Button( "New...", "Add a telescope. It starts from what the image says of its camera, focal length and focal ratio; you give " +
                               "it a name and check the values. It is kept when you press Save.", () => self.create() );
      this.renameButton = Button( "Rename...", "Give the selected telescope another name. The name is written into exported " +
                                  "files, so leave out anything you would not share.", () => self.rename() );
      this.deleteButton = Button( "Delete...", "Forget the selected saved telescope, at once after a question. A shipped telescope that you changed comes " +
                                  "back as shipped.", () => self.remove() );
      this.forgetButton = Button( "Forget results...", "Forget the patterns saved for the selected telescope, at once after a " +
                                  "question, and keep the telescope itself.", () => self.forget() );
      this.exportButton = Button( "Export...", "Write your saved telescopes to a file, to share them or keep a copy. Only " +
                                  "the telescopes' numbers and the names you typed are written: no file names, dates or sky " +
                                  "positions.", () => self.exportFile() );
      this.importButton = Button( "Import...", "Read telescopes from a file exported by this tool. You see what is new and " +
                                  "what it would replace before anything is kept.", () => self.importFile() );
      buttons.addStretch();
      this.saveButton = Button( "Save", "Save the changes made here. Nothing you change is kept before you press this.", () => self.save() );
      this.closeButton = Button( "Close", "Close this window. It asks first when changes are not saved.", () =>
      {
         if ( self.leave() )
            self.ok();
      } );
      sizer.add( buttons );
      // (the title bar's close box; Escape closes a dialog without it: D291)
      this.onClose = () => self.leave();
      this.onKeyPress = ( key ) =>
      {
         if ( key !== Key_Escape )
            return false;
         if ( self.leave() )
            self.ok();
         return true;
      };
      this.sizer = sizer;
      this.m_Fill();
      this.m_Offer();
      this.adjustToContents();
      MLRGuardWindow( this );
   }

   /*
    * D464: the telescope that took the image in the list, when it has no
    * profile; one offered before and left alone goes first.
    */
   m_Offer()
   {
      if ( this.offered !== null && this.drafts[this.offered] === undefined )
      {
         delete this.fresh[this.offered];
         delete this.missing[this.offered];
      }
      this.offered = null;
      this.offerText = "";
      const t = this.mainDialog.imageTelescope();
      if ( t !== null )
      {
         this.offered = this.m_New( t.name, t );
         this.offerText = "This image was taken with " + MLRTelescopeText( t ) + ", which has no profile yet. Check the values above and press Save.";
      }
      this.m_Fill();
   }

   m_IsOffered( t )
   {
      return t !== null && t.id === this.offered && this.fresh[t.id] !== undefined && this.drafts[t.id] === undefined;
   }

   /*
    * D464: selects the telescope offered; false when there is none.
    */
   selectOffer()
   {
      if ( this.offered === null || !this.selectTrain( this.offered ) )
         return false;
      this.m_Say( "" );
      return true;
   }

   /*
    * What of a telescope made here is not known, in a sentence, or "".
    */
   m_NotKnown( t )
   {
      if ( t === null || (this.fresh[t.id] === undefined && this.missing[t.id] === undefined) )
         return "";
      const words = [];
      if ( this.missing[t.id] === true )
         words.push( "whether it is a refractor or a reflector (choose the Type)" );
      else if ( this.missing[t.id] !== undefined )
         words.push( "the obstruction (type it)" );
      if ( !(t.apertureMm > 0) )
         words.push( "the aperture" );
      if ( !(t.focalLengthMm > 0) )
         words.push( "the focal length" );
      return (words.length > 0) ? "Not known yet: " + words.join( ", " ) + "." : "";
   }

   /*
    * The store and the merged list, read again.
    */
   m_Load()
   {
      this.store = MLRProfileStoreLoad( MLR_PROFILE_SETTINGS_PREFIX ).store;
      this.shipped = { cameras: MLRSeedCameraProfiles(), trains: MLRSeedOpticalTrains() };
      this.merged = MLRProfilesMerge( this.shipped, this.store );
   }

   m_Fill()
   {
      this.m_Load();
      this.list.clear();
      for ( const kept of this.merged.trains.concat( Object.values( this.fresh ).map( q => q.train ) ) )
      {
         const t = this.drafts[kept.id] || kept;
         const node = new TreeBoxNode( this.list );
         node.trainId = t.id;
         const fresh = this.fresh[t.id];
         const cam = (fresh !== undefined && fresh.camera !== null) ? fresh.camera : this.merged.cameras.find( c => c.id === t.cameraId );
         const keys = Object.keys( t.results ).filter( k => (t.results[k].lattices || []).length > 0 ||
                                                            (t.results[k].ghosts || []).length > 0 );
         const stored = this.store.trains.some( q => q.id === t.id );
         const shipped = this.shipped.trains.some( q => q.id === t.id );
         node.setText( 0, t.name );
         node.setText( 1, (cam !== undefined) ? cam.name : "-" );
         node.setText( 2, (t.focalLengthMm > 0) ? t.focalLengthMm.toFixed( 0 ) + " mm" : "-" );
         node.setText( 3, (t.focalLengthMm > 0 && t.apertureMm > 0) ? "f/" + (t.focalLengthMm/t.apertureMm).toFixed( 2 ) : "-" );
         node.setText( 4, (keys.length > 0) ? keys.map( k => k.replace( "|bin", ", bin " ) ).join( "; " ) : "none" );
         node.setText( 5, (fresh !== undefined) ? (this.m_IsOffered( t ) ? "this image's, no profile yet" : "new, not saved") :
                          (this.drafts[t.id] !== undefined) ? "changes not saved" :
                          (stored ? (shipped ? "shipped, changed" : "saved") : "shipped") );
         node.setText( 6, MLR_PROFILE_TYPES.find( q => q.type === this.m_Type( t ) ).list );
      }
      for ( let k = 0; k < 7; ++k )
         this.list.adjustColumnWidthToContents( k );
      this.m_Enable();
   }

   m_Selected()
   {
      const n = this.list.currentNode;
      if ( n === null || n === undefined || n.trainId === undefined )
         return null;
      return this.drafts[n.trainId] || this.merged.trains.find( t => t.id === n.trainId ) ||
             ((this.fresh[n.trainId] !== undefined) ? this.fresh[n.trainId].train : null);
   }

   /*
    * D471: a telescope's type as the window shows it: "refractor",
    * "reflector", or "" when nobody has said it yet.
    */
   m_Type( t )
   {
      const missing = (t !== null) ? this.missing[t.id] : true;
      return (missing === true) ? "" : ((missing !== undefined) ? missing : MLRTrainType( t ));
   }

   /*
    * D337: a field is being typed in: Save can be pressed (which takes what
    * was typed), before the field itself has said that it was left.
    */
   m_Typing()
   {
      this.saveButton.enabled = this.m_CanSave() || this.m_Typed().length > 0;
   }

   m_CanSave()
   {
      return Object.keys( this.drafts ).length > 0 || this.m_IsOffered( this.m_Selected() );
   }

   /*
    * The fields whose text is not what m_Enable() showed in them.
    */
   m_Typed()
   {
      return (this.shown === undefined || this.m_Selected() === null) ? [] : this.shown.filter( q => q.edit.text !== q.text );
   }

   /*
    * What was typed and not yet taken over is, as if each field were left.
    */
   m_TakeTyped()
   {
      // (taking one shows the draft again in all of them)
      for ( const [ edit, text ] of this.m_Typed().map( q => [ q.edit, q.edit.text ] ) )
      {
         edit.text = text;
         if ( edit === this.anglesEdit )
            this.anglesTyped();
         else
            edit.parent.evaluate();
      }
   }

   /*
    * The telescopes with changes that are not saved, by name.
    */
   m_Unsaved()
   {
      return Object.keys( this.drafts ).map( id => this.drafts[id].name );
   }

   /*
    * The line under the fields: text first (why a value was not taken, what
    * was saved), then what is not saved yet.
    */
   m_Say( text )
   {
      const names = this.m_Unsaved();
      const only = Object.keys( this.drafts ).every( id => this.fresh[id] !== undefined );
      const unsaved = (names.length > 0) ? (only ? names.join( ", " ) + ((names.length > 1) ? " are" : " is") + " new and not saved yet. Press Save to keep " +
                                                   ((names.length > 1) ? "them." : "it.") :
                                                   "Changes to " + names.join( ", " ) + " are not saved yet. Press Save to keep them.") : "";
      // D464: the telescope offered, and what of a new one is not known
      const t = this.m_Selected();
      const first = (text.length === 0 && this.m_IsOffered( t )) ? this.offerText : text;
      this.note.text = [ [ first, unsaved ].filter( q => q.length > 0 ).join( "  " ), this.m_NotKnown( t ) ].filter( q => q.length > 0 ).join( "\n" );
      this.saveButton.enabled = this.m_CanSave();
   }

   m_Enable()
   {
      const t = this.m_Selected();
      const stored = t !== null && this.store.trains.some( q => q.id === t.id );
      this.renameButton.enabled = t !== null;
      this.deleteButton.enabled = stored || (t !== null && this.fresh[t.id] !== undefined);
      this.forgetButton.enabled = t !== null && Object.keys( t.results ).length > 0;
      this.exportButton.enabled = this.store.trains.length > 0 || this.store.cameras.length > 0;
      // M11r (D237): the selected telescope's obstruction and vanes (setting
      // the state does not call onCheck)
      this.obstructionEdit.setValue( (t !== null) ? 100*t.obstruction : 0 );
      if ( t !== null && this.missing[t.id] !== undefined )
         this.obstructionEdit.edit.text = "";
      // D471 (setting the item does not call onItemSelected)
      const kind = this.m_Type( t );
      this.typeCombo.currentItem = MLR_PROFILE_TYPES.findIndex( q => q.type === kind );
      this.apertureEdit.setValue( (t !== null && t.apertureMm > 0) ? t.apertureMm : 0 );
      this.focalEdit.setValue( (t !== null && t.focalLengthMm > 0) ? t.focalLengthMm : 0 );
      this.anglesEdit.text = (t !== null) ? MLRVaneAnglesText( t.spiderAnglesDeg ) : "";
      for ( const c of [ this.typeCombo, this.apertureEdit, this.focalEdit ] )
         c.enabled = t !== null;
      // D471: what a refractor does not have
      this.obstructionEdit.enabled = this.vanesCheck.enabled = t !== null && kind !== "refractor";
      this.anglesEdit.enabled = this.vanesCheck.enabled && t.vanes !== false;
      this.onImageButton.enabled = this.anglesEdit.enabled && this.mainDialog.vanesCanBeDrawn();
      this.vanesCheck.state = (t === null || (t.vanes !== true && t.vanes !== false)) ? CheckState_ThirdState :
                              (t.vanes ? CheckState_Checked : CheckState_Unchecked);
      this.shown = [ this.obstructionEdit.edit, this.apertureEdit.edit, this.focalEdit.edit, this.anglesEdit ].map( e => ( { edit: e, text: e.text } ) );
      this.saveButton.enabled = this.m_CanSave();
   }

   /*
    * Selects the row of a telescope by id; false when there is none.
    */
   selectTrain( id )
   {
      for ( let k = 0; k < this.list.numberOfChildren; ++k )
      {
         const node = this.list.child( k );
         if ( node.trainId === id )
         {
            this.list.currentNode = node;
            this.m_Enable();
            return true;
         }
      }
      return false;
   }

   /*
    * D471: a type was chosen in the list, which shows what came of it.
    */
   typeChosen( type )
   {
      const t = this.m_Selected();
      if ( t !== null && !this.setType( t.id, type ) )
         this.m_Enable();
   }

   /*
    * D471: makes a telescope a "refractor" (no obstruction, no vanes) or a
    * "reflector": with what is kept of it when that was one, else its
    * obstruction is asked for. A draft until save(). Returns true when it is a
    * change.
    */
   setType( id, type )
   {
      const fresh = this.fresh[id];
      const kept = (fresh !== undefined) ? fresh.train : this.merged.trains.find( q => q.id === id );
      const now = this.drafts[id] || kept;
      if ( now === undefined || (type !== "refractor" && type !== "reflector") || this.m_Type( now ) === type )
         return false;
      if ( type === "refractor" )
         return this.setFields( id, { obstruction: 0, vanes: null, spiderAnglesDeg: [] } );
      if ( kept.obstruction > 0 )
         return this.setFields( id, { obstruction: kept.obstruction, vanes: (kept.vanes === undefined) ? null : kept.vanes,
                                      spiderAnglesDeg: kept.spiderAnglesDeg.slice() } );
      this.missing[id] = "reflector";
      this.drafts[id] = now;
      this.m_Fill();
      this.selectTrain( id );
      this.m_Say( "" );
      this.obstructionEdit.edit.hasFocus = true;
      return true;
   }

   /*
    * The box was clicked: its state is a change of the selected telescope.
    */
   vanesChanged()
   {
      const t = this.m_Selected();
      if ( t === null )
         return;
      const s = this.vanesCheck.state;
      this.setVanes( t.id, (s === CheckState_Checked) ? true : ((s === CheckState_Unchecked) ? false : null) );
   }

   /*
    * M11r (D237): a telescope's vanes: true, false, or null for "by the
    * optic" (no vanes field). The row stays selected. Returns true when it
    * is a change.
    */
   setVanes( id, value )
   {
      return (value === true || value === false || value === null) && this.setFields( id, { vanes: value } );
   }

   /*
    * The vanes' angles were typed: a change (a telescope with angles has
    * vanes), or, when they cannot be read, said and put back.
    */
   anglesTyped()
   {
      const t = this.m_Selected();
      if ( t === null || this.anglesEdit.text.trim() === MLRVaneAnglesText( t.spiderAnglesDeg ) )
         return;
      const typed = MLRVaneAnglesFromText( this.anglesEdit.text );
      if ( typed.anglesDeg === null )
      {
         this.anglesEdit.text = MLRVaneAnglesText( t.spiderAnglesDeg );
         this.m_Say( typed.problem );
         return;
      }
      if ( MLRVaneAnglesText( typed.anglesDeg ) === MLRVaneAnglesText( t.spiderAnglesDeg ) )
         return;
      this.setFields( t.id, Object.assign( { spiderAnglesDeg: MLRProfileVaneAngles( typed.anglesDeg ) },
                                           (typed.anglesDeg.length > 0) ? { vanes: true } : {} ) );
   }

   /*
    * D288: changes fields of a telescope (obstruction, vanes,
    * spiderAnglesDeg, apertureMm, focalLengthMm, name; vanes null: no vanes
    * field), as a draft until save() (D337). A draft equal to what is kept is
    * none. Returns true when it is a change.
    */
   setFields( id, fields )
   {
      const fresh = this.fresh[id];
      const kept = (fresh !== undefined) ? fresh.train : this.merged.trains.find( q => q.id === id );
      if ( kept === undefined )
         return false;
      const Clean = t => JSON.stringify( MLRNewOpticalTrain( JSON.parse( JSON.stringify( t ) ) ) );
      const now = this.drafts[id] || kept;
      const copy = Object.assign( JSON.parse( JSON.stringify( now ) ), fields );
      if ( copy.vanes === null )
         delete copy.vanes;
      let train = null;
      try
      {
         train = MLRNewOpticalTrain( copy );
      }
      catch ( x )
      {
         this.m_Enable();
         this.m_Say( "Not taken: " + String( x.message || x ) );
         return false;
      }
      // D464: an obstruction that was not known is now, a 0 too
      const given = fields.obstruction !== undefined && this.missing[id] !== undefined;
      if ( given )
         delete this.missing[id];
      if ( !given && JSON.stringify( train ) === Clean( now ) )
         return false;
      if ( fresh === undefined && this.missing[id] === undefined && JSON.stringify( train ) === Clean( kept ) )
         delete this.drafts[id];
      else
         this.drafts[id] = train;
      this.m_Fill();
      this.selectTrain( id );
      this.m_Say( "" );
      return true;
   }

   /*
    * D364 (the owner, 2026-12-27): New...: a telescope named by the user (name:
    * given instead of asked, the tests), from what is known of the image's,
    * selected and not kept before save(). Returns its id, or null.
    */
   create( name )
   {
      let text = name;
      if ( text === undefined )
      {
         // D464: the image's telescope, when it has no profile, by its name
         const own = this.mainDialog.imageTelescope();
         const p = new MLRTextPromptDialog( "New telescope", "Name:", (own !== null) ? own.name : "", "A name for this telescope. It is written into exported files, so leave " +
                                            "out anything you would not share." );
         if ( !p.execute() )
            return null;
         text = p.edit.text;
      }
      this.m_TakeTyped();
      // (D464: it takes the place of the one offered)
      const t = this.mainDialog.imageTelescope();
      if ( this.offered !== null && this.drafts[this.offered] === undefined )
      {
         delete this.fresh[this.offered];
         delete this.missing[this.offered];
         this.offered = null;
      }
      const id = this.m_New( text.trim(), t );
      this.drafts[id] = this.fresh[id].train;
      this.m_Fill();
      this.selectTrain( id );
      this.m_Say( "Check the values above." );
      return id;
   }

   /*
    * D364: a telescope of that name from what is known of the image's, into
    * fresh; its id. D464: own: what the image's telescope is known by
    * (MLRTelescopeOfPlan()), or null; an obstruction that neither the user, the
    * reflections found nor the telescope's name gives is missing.
    */
   m_New( name, own )
   {
      const seed = this.mainDialog.profileSeed();
      const taken = this.merged.trains.map( t => t.id ).concat( Object.keys( this.fresh ), this.merged.cameras.map( c => c.id ) );
      const typed = (seed.obstruction !== null || seed.fitted || own === null) ? seed.obstruction : own.obstruction;
      const q = MLRNewTrainFromPlan( seed.plan, { name, taken, obstruction: typed, epsilon: seed.epsilon } );
      let train = Object.assign( JSON.parse( JSON.stringify( q.train ) ), { provenance: "user" } );
      if ( train.apertureMm === null && own !== null )
         train.apertureMm = own.apertureMm;
      train = (seed.vanes !== null) ? MLRTrainWithVanes( train, true, seed.vanes.anglesDeg ) : MLRNewOpticalTrain( train );
      this.fresh[train.id] = { train, camera: q.camera };
      if ( typed === null && !seed.fitted )
         this.missing[train.id] = true;
      return train.id;
   }

   /*
    * The telescope made here and saved whose row is selected, or null.
    */
   madeSelected()
   {
      const t = this.m_Selected();
      return (t !== null && this.made.indexOf( t.id ) >= 0) ? t.id : null;
   }

   /*
    * D337: Save: every draft kept. A shipped telescope left equal to the
    * shipped one is no longer kept as a copy. The row stays selected. D464:
    * the telescope offered too when its row is selected; false, and nothing
    * kept, while a new one's obstruction is not known.
    */
   save()
   {
      this.m_TakeTyped();
      const t = this.m_Selected();
      if ( this.m_IsOffered( t ) )
         this.drafts[t.id] = t;
      const names = this.m_Unsaved();
      if ( names.length === 0 )
         return true;
      const unknown = Object.keys( this.drafts ).find( id => this.missing[id] !== undefined );
      if ( unknown !== undefined )
      {
         const name = this.drafts[unknown].name;
         this.m_Fill();
         this.selectTrain( unknown );
         this.m_Say( "Nothing was saved: " + ((this.missing[unknown] === true) ? "choose the type of " : "type the obstruction of ") + name + " first." );
         return false;
      }
      let store = this.store;
      for ( const id in this.drafts )
         store = MLRProfileIsShipped( this.drafts[id], this.shipped.trains ) ? MLRProfileStoreRemove( store, id ) :
                                                                               MLRProfileStorePut( store, this.drafts[id],
                                                                                                   (this.fresh[id] !== undefined) ? this.fresh[id].camera : null );
      for ( const id in this.drafts )
         if ( this.fresh[id] !== undefined )
         {
            this.made.push( id );
            delete this.fresh[id];
         }
      this.drafts = {};
      this.m_Write( store );
      if ( t !== null )
         this.selectTrain( t.id );
      this.m_Say( "Saved: " + names.join( ", " ) + "." );
      return true;
   }

   m_Write( store )
   {
      MLRProfileStoreSave( store, MLR_PROFILE_SETTINGS_PREFIX );
      this.changed = true;
      this.m_Load();
      // (the image's telescope may have a profile now, or none any more)
      if ( this.offered === null || this.drafts[this.offered] === undefined )
         this.m_Offer();
      else
         this.m_Fill();
   }

   /*
    * D337: before the window closes, or the store goes to a file: true to go
    * on, with the changes saved or let go as the user says; false to stay.
    */
   leave()
   {
      this.m_TakeTyped();
      const names = this.m_Unsaved();
      if ( names.length === 0 )
         return true;
      const answer = this.askUnsaved( "Save the changes to " + names.join( ", " ) + "?\n\nWith No they are lost." );
      if ( answer === StdButton_Yes && !this.save() )
         return false;
      if ( answer === StdButton_No )
      {
         this.drafts = {};
         this.fresh = {};
         this.missing = {};
         this.m_Offer();
         this.m_Say( "" );
      }
      return answer === StdButton_Yes || answer === StdButton_No;
   }

   askUnsaved( text )
   {
      return new MessageBox( text, "Telescope profiles", StdIcon_Question, StdButton_Yes, StdButton_No, StdButton_Cancel ).execute();
   }

   /*
    * D336: Set on image...: this window closes, and the main one starts
    * drawing the vanes for the selected telescope.
    */
   setOnImage()
   {
      const t = this.m_Selected();
      // (one offered is to be kept first, as a new one is)
      if ( this.m_IsOffered( t ) )
         this.drafts[t.id] = t;
      if ( t === null || !this.leave() || !this.merged.trains.some( q => q.id === t.id ) )
         return;
      this.onImage = t.id;
      this.ok();
   }

   rename()
   {
      const t = this.m_Selected();
      if ( t === null )
         return;
      const p = new MLRTextPromptDialog( "Rename telescope", "Name:", t.name,
                                         "A name for this telescope. It is written into exported files, so leave out " +
                                         "anything you would not share." );
      if ( !p.execute() || p.edit.text.trim().length === 0 )
         return;
      this.setFields( t.id, { name: p.edit.text.trim() } );
   }

   remove()
   {
      const t = this.m_Selected();
      if ( t === null )
         return;
      if ( this.fresh[t.id] !== undefined )
      {
         // (nothing of it was kept)
         delete this.fresh[t.id];
         delete this.drafts[t.id];
         delete this.missing[t.id];
         this.m_Fill();
         this.m_Say( "Not added: " + t.name + "." );
         return;
      }
      const shipped = this.shipped.trains.some( q => q.id === t.id );
      const ask = new MessageBox( shipped ? "Forget your changes to " + t.name + "? The shipped telescope comes back." :
                                            "Forget the saved telescope " + t.name + " and its patterns?",
                                  "Delete", StdIcon_Question, StdButton_Yes, StdButton_No );
      if ( ask.execute() !== StdButton_Yes )
         return;
      delete this.drafts[t.id];
      delete this.missing[t.id];
      this.m_Write( MLRProfileStoreRemove( this.store, t.id ) );
      this.m_Say( shipped ? t.name + " is as shipped again." : "Deleted: " + t.name + "." );
   }

   forget()
   {
      const t = this.m_Selected();
      if ( t === null )
         return;
      const ask = new MessageBox( "Forget the patterns saved for " + t.name + "?", "Forget results", StdIcon_Question,
                                  StdButton_Yes, StdButton_No );
      if ( ask.execute() !== StdButton_Yes )
         return;
      // (of what is kept; the changes not saved yet stay changes)
      const Without = q =>
      {
         const copy = JSON.parse( JSON.stringify( q ) );
         copy.results = {};
         copy.fieldMap.measurements = [];
         return MLRNewOpticalTrain( copy );
      };
      if ( this.drafts[t.id] !== undefined )
         this.drafts[t.id] = Without( this.drafts[t.id] );
      this.m_Write( MLRProfileStorePut( this.store, Without( this.merged.trains.find( q => q.id === t.id ) ), null ) );
      this.selectTrain( t.id );
      this.m_Say( "The patterns saved for " + t.name + " are forgotten." );
   }

   exportFile()
   {
      if ( !this.leave() )
         return;
      const d = new SaveFileDialog;
      d.caption = "Export telescope profiles";
      d.filters = [ [ "Telescope profiles", ".json" ] ];
      d.initialPath = "mlr-profiles.json";
      if ( !d.execute() )
         return;
      try
      {
         MLRProfileStoreExport( this.store, d.filePath );
         this.mainDialog.statusLabel.text = "Telescope profiles exported to " + d.filePath + ".";
      }
      catch ( x )
      {
         new MessageBox( String( x.message || x ), "Export", StdIcon_Error, StdButton_Ok ).execute();
      }
   }

   importFile()
   {
      const d = new OpenFileDialog;
      d.caption = "Import telescope profiles";
      d.filters = [ [ "Telescope profiles", ".json" ] ];
      if ( !d.execute() )
         return;
      const r = MLRProfileStoreImport( d.filePath );
      if ( r.store === null || r.problems.length > 0 && r.store.trains.length === 0 && r.store.cameras.length === 0 )
      {
         new MessageBox( "Nothing can be imported:\n" + r.problems.join( "\n" ), "Import", StdIcon_Error, StdButton_Ok ).execute();
         return;
      }
      const lines = [];
      for ( const t of r.store.trains )
         lines.push( (this.merged.trains.some( q => q.id === t.id ) ? "Replaces: " : "New: ") + t.name );
      for ( const c of r.store.cameras )
         lines.push( (this.merged.cameras.some( q => q.id === c.id ) ? "Replaces camera: " : "New camera: ") + c.name );
      if ( r.dropped.length > 0 )
         lines.push( "Left out (not known to this tool): " + r.dropped.join( ", " ) );
      if ( r.problems.length > 0 )
         lines.push( "Not imported: " + r.problems.join( "; " ) );
      const ask = new MessageBox( lines.join( "\n" ) + "\n\nImport these?", "Import", StdIcon_Question, StdButton_Yes, StdButton_No );
      if ( ask.execute() !== StdButton_Yes )
         return;
      let store = this.store;
      for ( const c of r.store.cameras )
         store = { version: store.version, cameras: store.cameras.filter( q => q.id !== c.id ).concat( [ c ] ), trains: store.trains };
      for ( const t of r.store.trains )
      {
         store = MLRProfileStorePut( store, t, null );
         delete this.drafts[t.id];
         delete this.missing[t.id];
      }
      this.m_Write( store );
      this.m_Say( "Imported: " + r.store.trains.map( t => t.name ).join( ", " ) + "." );
   }
};

#endif   // __MLRProfilesDialog_js

// ----------------------------------------------------------------------------
// EOF MLRProfilesDialog.js - Released 2027-01-01
// ----------------------------------------------------------------------------
