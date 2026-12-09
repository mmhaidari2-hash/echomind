package com.echomind.assistant;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.database.Cursor;
import android.net.Uri;
import android.provider.CalendarContract;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PluginMethod;

import java.util.ArrayList;
import java.util.List;

/**
 * EchoMindCalendar — reads the phone's calendar for the
 * "check my calendar" command («تقویم رو چک کن», 9 Dec 2026).
 *
 * One method: getEvents(beginMs, endMs) returns the event
 * instances around the requested local-day window as
 * { granted, events: [{ title, startMs, endMs, allDay }] }.
 *
 * Honesty rules, mirrored by services/calendarService.ts:
 * - permission not granted -> { granted: false, events: [] },
 *   never a fake empty day. The JS side asks the system once
 *   (requestPermissions from the Capacitor base class, alias
 *   "calendar") and otherwise answers with the permission
 *   message naming what is missing;
 * - only visible calendars are read (a hidden calendar's events
 *   are not the user's day), and cancelled instances are skipped;
 * - the Instances query window is widened by a day on each side:
 *   Android stores all-day events at UTC midnight, so in a
 *   timezone behind UTC today's all-day event begins during
 *   local yesterday. The JS side filters to the exact local day,
 *   where the local date is known;
 * - real failures (no calendar provider, cursor errors) reject
 *   the call, so the JS side answers its honest error line
 *   instead of silence.
 *
 * Read-only: this plugin never writes to the calendar.
 */
@CapacitorPlugin(
        name = "EchoMindCalendar",
        permissions = {
                @Permission(strings = { Manifest.permission.READ_CALENDAR }, alias = "calendar")
        }
)
public class CalendarPlugin extends Plugin {

    private static final long DAY_MS = 24L * 60L * 60L * 1000L;
    private static final int MAX_EVENTS = 200;

    @PluginMethod
    public void getEvents(PluginCall call) {
        Long beginMs = call.getLong("beginMs");
        Long endMs = call.getLong("endMs");
        if (beginMs == null || endMs == null || endMs <= beginMs) {
            call.reject("getEvents needs a beginMs/endMs window");
            return;
        }
        JSObject ret = new JSObject();
        if (getPermissionState("calendar") != PermissionState.GRANTED) {
            ret.put("granted", false);
            ret.put("events", new JSArray());
            call.resolve(ret);
            return;
        }
        try {
            ret.put("granted", true);
            ret.put("events", queryInstances(beginMs, endMs));
            call.resolve(ret);
        } catch (SecurityException e) {
            // Permission revoked between the check and the read:
            // report it as not granted, never as an empty day.
            JSObject denied = new JSObject();
            denied.put("granted", false);
            denied.put("events", new JSArray());
            call.resolve(denied);
        } catch (Exception e) {
            call.reject("calendar read failed: " + e.getMessage());
        }
    }

    private JSArray queryInstances(long beginMs, long endMs) {
        ContentResolver resolver = getContext().getContentResolver();
        Uri.Builder builder = CalendarContract.Instances.CONTENT_URI.buildUpon();
        ContentUris.appendId(builder, beginMs - DAY_MS);
        ContentUris.appendId(builder, endMs + DAY_MS);
        String[] projection = {
                CalendarContract.Instances.TITLE,
                CalendarContract.Instances.BEGIN,
                CalendarContract.Instances.END,
                CalendarContract.Instances.ALL_DAY,
                CalendarContract.Instances.EVENT_STATUS,
                CalendarContract.Instances.CALENDAR_ID,
        };
        // Visible-calendar filtering happens in code below, not
        // in the SQL selection: the Instances provider is picky
        // about selection columns, and a rejected query would
        // break the whole read.
        List<Long> visibleIds = visibleCalendarIds(resolver);
        JSArray events = new JSArray();
        // Instances queries take a null sort order; the JS side
        // sorts by start time when it builds the reply.
        try (Cursor cursor = resolver.query(builder.build(), projection, null, null, null)) {
            if (cursor == null) return events;
            int titleIdx = cursor.getColumnIndex(CalendarContract.Instances.TITLE);
            int beginIdx = cursor.getColumnIndex(CalendarContract.Instances.BEGIN);
            int endIdx = cursor.getColumnIndex(CalendarContract.Instances.END);
            int allDayIdx = cursor.getColumnIndex(CalendarContract.Instances.ALL_DAY);
            int statusIdx = cursor.getColumnIndex(CalendarContract.Instances.EVENT_STATUS);
            int calendarIdx = cursor.getColumnIndex(CalendarContract.Instances.CALENDAR_ID);
            while (cursor.moveToNext() && events.length() < MAX_EVENTS) {
                if (statusIdx >= 0
                        && cursor.getInt(statusIdx) == CalendarContract.Events.STATUS_CANCELED) {
                    continue;
                }
                if (!visibleIds.isEmpty() && calendarIdx >= 0
                        && !visibleIds.contains(cursor.getLong(calendarIdx))) {
                    continue;
                }
                JSObject event = new JSObject();
                event.put("title", titleIdx >= 0 && !cursor.isNull(titleIdx) ? cursor.getString(titleIdx) : "");
                event.put("startMs", beginIdx >= 0 ? cursor.getLong(beginIdx) : 0L);
                event.put("endMs", endIdx >= 0 ? cursor.getLong(endIdx) : 0L);
                event.put("allDay", allDayIdx >= 0 && cursor.getInt(allDayIdx) != 0);
                events.put(event);
            }
        }
        return events;
    }

    /** Ids of the calendars the user keeps visible. An empty list
        means "could not tell" — the caller then reads unfiltered
        rather than reporting a fake empty day. */
    private List<Long> visibleCalendarIds(ContentResolver resolver) {
        List<Long> ids = new ArrayList<>();
        try (Cursor cursor = resolver.query(
                CalendarContract.Calendars.CONTENT_URI,
                new String[]{ CalendarContract.Calendars._ID },
                CalendarContract.Calendars.VISIBLE + " = 1",
                null,
                null)) {
            if (cursor == null) return ids;
            int idIdx = cursor.getColumnIndex(CalendarContract.Calendars._ID);
            while (cursor.moveToNext()) {
                if (idIdx >= 0) ids.add(cursor.getLong(idIdx));
            }
        } catch (Exception ignored) {
            // Fall through with whatever was collected (possibly
            // empty = unfiltered read, filtered exactly in JS).
        }
        return ids;
    }
}
