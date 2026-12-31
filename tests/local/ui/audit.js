// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// audit.js - Released 2026-12-31
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 1.0.35
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

#ifndef __audit_js
#define __audit_js

/*
 * A measured look at a window: every visible control, whether its text fits,
 * whether it lies inside its parent and beside its neighbours, its tooltip.
 */
var s_AuditLines = [];
var s_AuditDir = "";
var s_AuditOut = "";
var s_AuditSeen = {};

function AuditEmit( line )
{
   s_AuditLines.push( line );
   console.writeln( line );
   File.writeTextFile( s_AuditOut, s_AuditLines.join( "\n" ) + "\n" );
}

function AuditKind( c )
{
   for ( const [ n, k ] of [ [ "TreeBox", TreeBox ], [ "ComboBox", ComboBox ], [ "SpinBox", SpinBox ], [ "ToolButton", ToolButton ], [ "PushButton", PushButton ],
                             [ "CheckBox", CheckBox ], [ "RadioButton", RadioButton ], [ "TextBox", TextBox ], [ "Edit", Edit ], [ "Label", Label ],
                             [ "GroupBox", GroupBox ], [ "Slider", Slider ], [ "ScrollBox", ScrollBox ] ] )
      try
      {
         if ( c instanceof k )
            return n;
      }
      catch ( x )
      {
      }
   return "Control";
}

function AuditPlain( t )
{
   return /<[a-z\/][^>]*>/i.test( t ) ? t.replace( /<br\s*\/?>/gi, "\n" ).replace( /<[^>]+>/g, "" ) : t;
}

function AuditWrapped( font, text, width )
{
   let n = 0;
   for ( const line of text.split( "\n" ) )
   {
      let lines = 1;
      let w = 0;
      for ( const word of line.split( " " ) )
      {
         const ww = font.width( word + " " );
         if ( w > 0 && w + font.width( word ) > width )
         {
            ++lines;
            w = 0;
         }
         w += ww;
      }
      n += lines;
   }
   return n;
}

/*
 * What a control needs beside its text, measured on free ones.
 */
var s_AuditPads = null;
function AuditPads()
{
   if ( s_AuditPads !== null )
      return s_AuditPads;
   const d = new Dialog;
   d.sizer = new VerticalSizer;
   const t = "Sample text of a control";
   const made = {};
   for ( const [ n, k ] of [ [ "PushButton", PushButton ], [ "CheckBox", CheckBox ], [ "RadioButton", RadioButton ], [ "Label", Label ] ] )
   {
      const c = new k( d );
      c.text = t;
      const row = new HorizontalSizer;
      row.add( c );
      row.addStretch();
      d.sizer.add( row );
      made[n] = c;
   }
   const combo = new ComboBox( d );
   combo.addItem( t );
   const row = new HorizontalSizer;
   row.add( combo );
   row.addStretch();
   d.sizer.add( row );
   made.ComboBox = combo;
   d.setMinWidth( 600 );
   d.adjustToContents();
   d.show();
   CoreApplication.processEvents();
   s_AuditPads = {};
   for ( const n in made )
      s_AuditPads[n] = made[n].width - made[n].font.width( t );
   AuditEmit( "INFO pads beside the text: " + JSON.stringify( s_AuditPads ) + "; font " + d.font.face + " " + d.font.pointSize + " pt, line " + d.font.lineSpacing + ", ratio " + d.displayPixelRatio +
              ", ui " + d.logicalPixelsToPhysical( 100 ) + " % ; screen " + JSON.stringify( [ d.availableScreenRect.width, d.availableScreenRect.height ] ) );
   d.hide();
   return s_AuditPads;
}

function AuditTipOf( c, window )
{
   for ( let p = c; p !== null && p !== undefined; p = p.parent )
   {
      if ( p.toolTip.length > 0 )
         return p.toolTip;
      if ( p === window )
         break;
   }
   return "";
}

function Audit( window, where, picture )
{
   const pads = AuditPads();
   CoreApplication.processEvents();
   CoreApplication.processEvents();
   const found = [];
   const Say = ( kind, text ) =>
   {
      const key = kind + "|" + text;
      if ( s_AuditSeen[key] === undefined )
      {
         s_AuditSeen[key] = where;
         found.push( kind + "  " + text );
      }
   };
   let count = 0;
   const Rect2 = c =>
   {
      const p = c.localToControl( window, 0, 0 );
      return { x: p.x, y: p.y, w: c.width, h: c.height };
   };
   const Name = ( c, kind ) =>
   {
      let t = "";
      if ( [ "Label", "PushButton", "CheckBox", "RadioButton", "ToolButton", "Edit" ].indexOf( kind ) >= 0 )
         t = String( c.text || "" );
      else if ( kind === "ComboBox" )
         t = c.numberOfItems > 0 ? c.itemText( Math.max( 0, c.currentItem ) ) : "(empty)";
      else if ( kind === "GroupBox" )
         t = c.title;
      return kind + " \"" + AuditPlain( t ).replace( /\n/g, "/" ).substring( 0, 90 ) + "\"";
   };
   const Walk = ( c, inScroll ) =>
   {
      const kind = AuditKind( c );
      const kids = [];
      for ( const k of Array.from( c.children || [] ) )
         if ( k instanceof Control && !(k instanceof Dialog) && k.visible && k.width > 0 && k.height > 0 )
            kids.push( k );
      if ( c !== window )
      {
         ++count;
         const f = c.font;
         const name = Name( c, kind );
         const w = c.width;
         const h = c.height;
         const Cut = ( need, what ) =>
         {
            if ( need > w )
               Say( "CUT", (what || name) + ": " + w + " px of " + need );
            else if ( need > 0 && w - need < 0.06*need && c.minWidth === c.maxWidth )
               Say( "TIGHT", (what || name) + ": " + w + " px for " + need );
         };
         if ( kind === "Label" && c.text.length > 0 )
         {
            const text = AuditPlain( c.text );
            const margin = 2*(c.margin || 0);
            if ( c.wordWrapping )
            {
               const lines = AuditWrapped( f, text, w - margin );
               const need = lines*f.lineSpacing + margin;
               if ( need > h + 2 )
                  Say( "CUT", name + ": " + lines + " lines need " + need + " px, " + h + " px high, " + w + " wide" );
            }
            else
            {
               Cut( Math.max( ...text.split( "\n" ).map( t => f.width( t ) ) ) + margin );
               if ( text.split( "\n" ).length*f.lineSpacing + margin > h + 2 )
                  Say( "CUT", name + ": " + h + " px high for " + text.split( "\n" ).length + " lines" );
            }
         }
         else if ( kind === "PushButton" && c.text.length > 0 )
         {
            const icon = (c.icon !== undefined && c.icon !== null && c.icon.width > 0) ? c.icon.width/((c.displayPixelRatio > 0) ? 1 : 1) + 4 : 0;
            Cut( f.width( c.text ) + Math.min( 8, pads.PushButton ) + icon );
         }
         else if ( kind === "CheckBox" || kind === "RadioButton" )
            Cut( f.width( c.text ) + pads[kind] - 4 );
         else if ( kind === "ComboBox" )
         {
            let worst = "";
            for ( let k = 0; k < c.numberOfItems; ++k )
               if ( f.width( c.itemText( k ) ) > f.width( worst ) )
                  worst = c.itemText( k );
            Cut( f.width( worst ) + pads.ComboBox - 6, "ComboBox item \"" + worst + "\"" );
         }
         else if ( kind === "Edit" && c.text.length > 0 )
         {
            if ( f.width( c.text ) + 8 > w )
               Say( c.readOnly ? "EDIT-RO" : "EDIT", name + ": " + w + " px of " + (f.width( c.text ) + 8) );
         }
         else if ( kind === "GroupBox" )
            Cut( f.width( c.title ) + 16 );
         else if ( kind === "TreeBox" )
         {
            let sum = 0;
            for ( let k = 0; k < c.numberOfColumns; ++k )
            {
               const cw = c.columnWidth( k );
               sum += cw;
               const head = c.headerVisible ? c.headerText( k ) : "";
               if ( head.length > 0 && f.width( head ) + 8 > cw )
                  Say( "CUT", "TreeBox header \"" + head + "\": " + cw + " px of " + (f.width( head ) + 8) );
               for ( let j = 0; j < c.numberOfChildren; ++j )
               {
                  const t = c.child( j ).text( k );
                  if ( t.length > 0 && f.width( t ) + 8 > cw )
                     Say( "CUT", "TreeBox cell \"" + t + "\" under \"" + head + "\": " + cw + " px of " + (f.width( t ) + 8) );
               }
            }
            if ( sum > w )
               Say( "SCROLL", "TreeBox " + c.headerText( 0 ) + "/" + c.headerText( 1 ) + ": columns " + sum + " px in " + w );
         }
         // inside its parent
         const p = c.parent;
         if ( !(inScroll === c) && p !== null && p !== undefined && (p.width > 0) )
         {
            const at = c.localToControl( p, 0, 0 );
            if ( at.x < 0 || at.y < 0 || at.x + w > p.width + 1 || at.y + h > p.height + 1 )
               Say( "OUTSIDE", name + ": " + at.x + "," + at.y + " " + w + "x" + h + " in " + AuditKind( p ) + " " + p.width + "x" + p.height );
         }
         // a tooltip on what can be used
         if ( [ "PushButton", "ToolButton", "CheckBox", "RadioButton", "ComboBox", "Edit", "Slider", "TreeBox", "SpinBox" ].indexOf( kind ) >= 0 )
         {
            const tip = AuditTipOf( c, window );
            if ( tip.length === 0 && !(p !== null && p.objectId === "IWSectionBar") )
               Say( "NOTIP", name );
            const lines = tip.split( "\n" );
            const wide = Math.max( ...lines.map( t => t.length ) );
            if ( wide > 75 )
               Say( "TIPWIDE", name + ": " + wide + " characters" );
            if ( lines.length > 16 )
               Say( "TIPLONG", name + ": " + lines.length + " lines" );
         }
         if ( kind !== "Control" && kind !== "GroupBox" && kind !== "ScrollBox" && kind !== "TreeBox" && kind !== "TextBox" )
            if ( h > 3*f.lineSpacing + 14 && kind !== "Label" )
               Say( "TALL", name + ": " + h + " px" );
      }
      // the neighbours
      if ( kind === "TreeBox" || kind === "TextBox" || kind === "ComboBox" || kind === "Edit" || kind === "SpinBox" )
         return;
      if ( kind !== "ScrollBox" )
         for ( let i = 0; i < kids.length; ++i )
            for ( let j = i + 1; j < kids.length; ++j )
            {
               const a = Rect2( kids[i] );
               const b = Rect2( kids[j] );
               const ox = Math.min( a.x + a.w, b.x + b.w ) - Math.max( a.x, b.x );
               const oy = Math.min( a.y + a.h, b.y + b.h ) - Math.max( a.y, b.y );
               if ( ox > 1 && oy > 1 )
                  Say( "OVERLAP", Name( kids[i], AuditKind( kids[i] ) ) + " and " + Name( kids[j], AuditKind( kids[j] ) ) + ": " + ox + "x" + oy + " px" );
            }
      for ( const k of kids )
         if ( kind === "ScrollBox" )
         {
            for ( const q of Array.from( k.children || [] ) )
               if ( q instanceof Control && q.visible && q.width > 0 )
                  Walk( q, q );
         }
         else
            Walk( k, inScroll );
   };
   Walk( window, null );
   const s = window.availableScreenRect;
   AuditEmit( "=== " + where + ": " + window.width + " x " + window.height + ", least " + window.minWidth + " x " + window.minHeight + ", " + count + " controls" );
   if ( window.width > s.width || window.height > s.height )
      AuditEmit( "  BIG  larger than the screen " + s.width + " x " + s.height );
   for ( const t of found )
      AuditEmit( "  " + t );
   if ( picture !== false )
      try
      {
         window.render().save( s_AuditDir + "/" + where.replace( /[^A-Za-z0-9]+/g, "-" ) + ".png" );
      }
      catch ( x )
      {
         AuditEmit( "  no picture: " + x );
      }
}

function AuditTry( name, fn )
{
   try
   {
      fn();
   }
   catch ( x )
   {
      AuditEmit( "ERROR " + name + ": " + x + " | " + String( x.stack || "" ).split( "\n" ).slice( 1, 5 ).join( " | " ) );
   }
}

#endif   // __audit_js

// ----------------------------------------------------------------------------
// EOF audit.js - Released 2026-12-31
// ----------------------------------------------------------------------------
