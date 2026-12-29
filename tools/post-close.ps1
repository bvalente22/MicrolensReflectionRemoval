<#
.SYNOPSIS
Sends one window, found by its exact title, what a click on its title bar's
close box (WM_CLOSE) or the Escape key sends (the closeWindow checks of
tests/pi/MLRDialogTests.js; not shipped).

.DESCRIPTION
Waits DelaySeconds after the window has appeared (up to 20 s), posts the
message and prints "posted ...". It prints "no window" when there is none
and "several windows" (posting nothing) when the title is not unique. The
title may carry a suffix after " | " (the dialog's progress).
#>
param(
   [Parameter( Mandatory = $true )] [string] $Title,
   [ValidateSet( "close", "escape" )] [string] $How = "close",
   [double] $DelaySeconds = 2
)

Add-Type @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class MLRPostClose
{
   delegate bool EnumProc( IntPtr h, IntPtr l );
   [DllImport( "user32.dll" )] static extern bool EnumWindows( EnumProc f, IntPtr l );
   [DllImport( "user32.dll", CharSet = CharSet.Unicode )] static extern int GetWindowText( IntPtr h, StringBuilder s, int n );
   [DllImport( "user32.dll" )] static extern bool IsWindowVisible( IntPtr h );
   [DllImport( "user32.dll" )] public static extern bool PostMessage( IntPtr h, uint m, IntPtr w, IntPtr l );
   public static List<IntPtr> Find( string title )
   {
      var found = new List<IntPtr>();
      EnumWindows( ( h, l ) =>
      {
         var s = new StringBuilder( 512 );
         GetWindowText( h, s, 512 );
         string t = s.ToString();
         if ( IsWindowVisible( h ) && ( t == title || t.StartsWith( title + " | " ) ) )
            found.Add( h );
         return true;
      }, IntPtr.Zero );
      return found;
   }
}
"@

$found = @()
for ( $k = 0; $k -lt 100 -and $found.Count -eq 0; ++$k )
{
   $found = @( [MLRPostClose]::Find( $Title ) )
   if ( $found.Count -eq 0 ) { Start-Sleep -Milliseconds 200 }
}
if ( $found.Count -eq 0 ) { "no window"; exit 1 }
Start-Sleep -Milliseconds ([int]( 1000*$DelaySeconds ))
$found = @( [MLRPostClose]::Find( $Title ) )
if ( $found.Count -ne 1 ) { if ( $found.Count -eq 0 ) { "no window" } else { "several windows" }; exit 1 }
$ok = $true
if ( $How -eq "close" )
{
   $ok = [MLRPostClose]::PostMessage( $found[0], 0x0010, [IntPtr]::Zero, [IntPtr]::Zero )
}
else
{
   $ok = [MLRPostClose]::PostMessage( $found[0], 0x0100, [IntPtr] 0x1B, [IntPtr] 0x00010001 )
   $ok = [MLRPostClose]::PostMessage( $found[0], 0x0101, [IntPtr] 0x1B, [IntPtr] ( [int] -1073676287 ) ) -and $ok
}
if ( $ok ) { "posted $How" } else { "not posted"; exit 1 }
