#!/usr/bin/env python3
"""
Zwift API client for authentication, profile retrieval, and activity listing.
Uses the unofficial Zwift mobile API endpoints.
"""

import json
import sys
import time
import requests

ZWIFT_AUTH_URL = "https://secure.zwift.com/auth/realms/zwift/protocol/openid-connect/token"
ZWIFT_API_BASE = "https://us-or-rly101.zwift.com"
CLIENT_ID = "Zwift_Mobile_Link"


def authenticate(username: str, password: str) -> dict:
    """
    Authenticate with Zwift using username/password.
    Returns token data including access_token, refresh_token, expires_in.
    """
    data = {
        "username": username,
        "password": password,
        "grant_type": "password",
        "client_id": CLIENT_ID,
    }

    try:
        r = requests.post(ZWIFT_AUTH_URL, data=data, timeout=30)
        if r.status_code == 200:
            token_data = r.json()
            return {
                "success": True,
                "accessToken": token_data.get("access_token"),
                "refreshToken": token_data.get("refresh_token"),
                "expiresIn": token_data.get("expires_in"),
                "tokenType": token_data.get("token_type"),
            }
        elif r.status_code == 401:
            return {
                "success": False,
                "error": "Invalid username or password. Please check your Zwift credentials.",
            }
        else:
            return {
                "success": False,
                "error": f"Authentication failed with status {r.status_code}: {r.text[:200]}",
            }
    except requests.exceptions.ConnectionError:
        return {
            "success": False,
            "error": "Could not connect to Zwift servers. Please check your internet connection.",
        }
    except requests.exceptions.Timeout:
        return {
            "success": False,
            "error": "Connection to Zwift timed out. Please try again.",
        }
    except Exception as e:
        return {
            "success": False,
            "error": f"Authentication error: {str(e)}",
        }


def refresh_token(refresh_token_str: str) -> dict:
    """Refresh an expired access token."""
    data = {
        "refresh_token": refresh_token_str,
        "grant_type": "refresh_token",
        "client_id": CLIENT_ID,
    }

    try:
        r = requests.post(ZWIFT_AUTH_URL, data=data, timeout=30)
        if r.status_code == 200:
            token_data = r.json()
            return {
                "success": True,
                "accessToken": token_data.get("access_token"),
                "refreshToken": token_data.get("refresh_token"),
                "expiresIn": token_data.get("expires_in"),
            }
        else:
            return {
                "success": False,
                "error": f"Token refresh failed: {r.status_code}",
            }
    except Exception as e:
        return {
            "success": False,
            "error": f"Token refresh error: {str(e)}",
        }


def get_profile(access_token: str) -> dict:
    """Get the authenticated user's Zwift profile."""
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/json",
    }

    try:
        r = requests.get(f"{ZWIFT_API_BASE}/api/profiles/me", headers=headers, timeout=30)
        if r.status_code == 200:
            profile = r.json()
            return {
                "success": True,
                "profile": {
                    "id": profile.get("id"),
                    "firstName": profile.get("firstName", ""),
                    "lastName": profile.get("lastName", ""),
                    "weight": profile.get("weight"),
                    "ftp": profile.get("ftp"),
                    "totalDistance": profile.get("totalDistance"),
                    "totalTimeInMinutes": profile.get("totalTimeInMinutes"),
                    "totalRides": profile.get("totalInKomJersey", 0),
                },
            }
        elif r.status_code == 401:
            return {"success": False, "error": "Token expired or invalid"}
        else:
            return {"success": False, "error": f"Profile fetch failed: {r.status_code}"}
    except Exception as e:
        return {"success": False, "error": f"Profile error: {str(e)}"}


def get_activities(access_token: str, player_id: int, start: int = 0, limit: int = 30) -> dict:
    """Get a list of the user's recent activities."""
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/json",
    }

    try:
        url = f"{ZWIFT_API_BASE}/api/profiles/{player_id}/activities?start={start}&limit={limit}"
        r = requests.get(url, headers=headers, timeout=30)
        if r.status_code == 200:
            activities_raw = r.json()
            activities = []
            for act in activities_raw:
                activity = {
                    "id": act.get("id"),
                    "profileId": act.get("id_str", str(act.get("id", ""))),
                    "name": act.get("name", "Zwift Ride"),
                    "startDate": act.get("startDate"),
                    "endDate": act.get("endDate"),
                    "distanceInMeters": act.get("distanceInMeters"),
                    "movingTimeInMs": act.get("movingTimeInMs"),
                    "avgWatts": act.get("avgWatts"),
                    "maxWatts": act.get("maxWatts"),
                    "avgHeartRate": act.get("avgHeartRate"),
                    "maxHeartRate": act.get("maxHeartRate"),
                    "avgCadenceInRotationsPerMinute": act.get("avgCadenceInRotationsPerMinute"),
                    "calories": act.get("calories"),
                    "totalElevation": act.get("totalElevation"),
                    "rideOnGiven": act.get("rideOnGiven", False),
                    "activityRideOnCount": act.get("activityRideOnCount", 0),
                    "sport": act.get("sport", "CYCLING"),
                }
                # Calculate duration in seconds
                if activity["movingTimeInMs"]:
                    activity["durationSeconds"] = int(activity["movingTimeInMs"] / 1000)
                activities.append(activity)
            return {"success": True, "activities": activities}
        elif r.status_code == 401:
            return {"success": False, "error": "Token expired or invalid"}
        else:
            return {"success": False, "error": f"Activities fetch failed: {r.status_code}"}
    except Exception as e:
        return {"success": False, "error": f"Activities error: {str(e)}"}


def download_activity_fit(access_token: str, player_id: int, activity_id: int, output_path: str) -> dict:
    """Download the FIT file for a specific activity."""
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/octet-stream",
    }

    try:
        # Try the FIT file endpoint
        url = f"{ZWIFT_API_BASE}/api/profiles/{player_id}/activities/{activity_id}"
        r = requests.get(url, headers=headers, timeout=60)

        if r.status_code == 200:
            # The response might be JSON with fitFileBucket/fitFileKey or direct binary
            content_type = r.headers.get("Content-Type", "")

            if "application/json" in content_type:
                # Response is JSON with activity details including fit file URL
                activity_data = r.json()
                fit_url = activity_data.get("fitFileBucket")

                if fit_url:
                    # Download the actual FIT file
                    fit_r = requests.get(fit_url, timeout=60)
                    if fit_r.status_code == 200:
                        with open(output_path, 'wb') as f:
                            f.write(fit_r.content)
                        return {"success": True, "path": output_path, "size": len(fit_r.content)}
                    else:
                        return {"success": False, "error": f"FIT download failed: {fit_r.status_code}"}
                else:
                    return {"success": False, "error": "No FIT file URL in activity data"}
            else:
                # Direct binary response
                with open(output_path, 'wb') as f:
                    f.write(r.content)
                return {"success": True, "path": output_path, "size": len(r.content)}

        elif r.status_code == 401:
            return {"success": False, "error": "Token expired or invalid"}
        elif r.status_code == 404:
            return {"success": False, "error": "Activity not found"}
        else:
            return {"success": False, "error": f"Download failed: {r.status_code}"}
    except Exception as e:
        return {"success": False, "error": f"Download error: {str(e)}"}


if __name__ == '__main__':
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Usage: zwift_api.py <command> [args...]"}))
        sys.exit(1)

    command = sys.argv[1]

    try:
        if command == "auth":
            if len(sys.argv) < 4:
                print(json.dumps({"error": "Usage: zwift_api.py auth <username> <password>"}))
                sys.exit(1)
            result = authenticate(sys.argv[2], sys.argv[3])
            print(json.dumps(result))

        elif command == "refresh":
            if len(sys.argv) < 3:
                print(json.dumps({"error": "Usage: zwift_api.py refresh <refresh_token>"}))
                sys.exit(1)
            result = refresh_token(sys.argv[2])
            print(json.dumps(result))

        elif command == "profile":
            if len(sys.argv) < 3:
                print(json.dumps({"error": "Usage: zwift_api.py profile <access_token>"}))
                sys.exit(1)
            result = get_profile(sys.argv[2])
            print(json.dumps(result))

        elif command == "activities":
            if len(sys.argv) < 4:
                print(json.dumps({"error": "Usage: zwift_api.py activities <access_token> <player_id> [start] [limit]"}))
                sys.exit(1)
            start = int(sys.argv[4]) if len(sys.argv) > 4 else 0
            limit = int(sys.argv[5]) if len(sys.argv) > 5 else 30
            result = get_activities(sys.argv[2], int(sys.argv[3]), start, limit)
            print(json.dumps(result))

        elif command == "download":
            if len(sys.argv) < 6:
                print(json.dumps({"error": "Usage: zwift_api.py download <access_token> <player_id> <activity_id> <output_path>"}))
                sys.exit(1)
            result = download_activity_fit(sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), sys.argv[5])
            print(json.dumps(result))

        else:
            print(json.dumps({"error": f"Unknown command: {command}"}))
            sys.exit(1)

    except Exception as e:
        print(json.dumps({"error": str(e)}))
        sys.exit(1)
