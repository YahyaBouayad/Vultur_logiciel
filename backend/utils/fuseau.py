"""Fuseau horaire de l'entreprise.

Les dates-heures sont stockées en UTC naïf (convention de `stock_mouvements.date`,
`inventaires.date_creation`...). Les notions de « jour » vues par l'utilisateur (stock à la
fin du jour J, date du jour) s'entendent en heure LOCALE de l'entreprise.

Fuseau configurable par la variable d'environnement APP_TIMEZONE (défaut Africa/Casablanca).
Le paquet `tzdata` (requirements.txt) fournit la base des fuseaux quand le système ne l'a pas
(Windows, images Docker « slim »).
"""
import datetime
import os
from zoneinfo import ZoneInfo

APP_TIMEZONE = os.getenv("APP_TIMEZONE") or "Africa/Casablanca"
TZ_ENTREPRISE = ZoneInfo(APP_TIMEZONE)


def date_locale_du_jour() -> datetime.date:
    """Date du jour dans le fuseau de l'entreprise."""
    return datetime.datetime.now(TZ_ENTREPRISE).date()


def local_vers_utc_naif(dt_local: datetime.datetime) -> datetime.datetime:
    """Date-heure locale naïve (fuseau de l'entreprise) → UTC naïf, comparable aux colonnes en base."""
    return dt_local.replace(tzinfo=TZ_ENTREPRISE).astimezone(datetime.timezone.utc).replace(tzinfo=None)


def fin_jour_utc_naif(jour: datetime.date) -> datetime.datetime:
    """Fin du jour J (23:59:59.999999 heure locale) exprimée en UTC naïf."""
    return local_vers_utc_naif(datetime.datetime.combine(jour, datetime.time.max))
